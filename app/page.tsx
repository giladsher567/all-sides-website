import Feed from "@/components/Feed";
import { Cluster, BiasScore, biasBucket } from "@/lib/types";
import { SourcePool } from "@/lib/bias";
import { supabaseAnon } from "@/lib/supabase";

// נקרא חי מ-Supabase. ISR: מתרענן כל 2 דקות (ה-ingestion רץ כל ~30 דק').
export const revalidate = 120;

// ציון טרנדינג: כיסוי (מספר מקורות) מדורג בדעיכת זמן — סיפורים חמים עם כיסוי רחב עולים.
function trendingScore(c: Cluster): number {
  const hoursAgo = Math.max(0, (Date.now() - new Date(c.lastUpdatedAt).getTime()) / 3600000);
  return c.sourceCount / (1 + hoursAgo / 6);
}

// כשל DB לא נבלע בשקט: מוחזר כ-error כדי שהמסך יבדיל בין "אין חדשות" ל"ה-DB נפל".
interface FeedData {
  clusters: Cluster[];
  pool?: SourcePool;
  error: string | null;
}

// כמה מקורות פעילים יש בכל צד — הבסיס לחישוב Blindspot (ראה lib/bias.ts).
// כשל כאן לא מפיל את הפיד: בלי pool פשוט לא תוצג תגית Blindspot.
async function getSourcePool(db: ReturnType<typeof supabaseAnon>): Promise<SourcePool | undefined> {
  const { data, error } = await db
    .from("sources")
    .select("bias_security, access")
    .eq("active", true);
  if (error || !data) {
    console.error("getSourcePool:", error?.message);
    return undefined;
  }
  const pool: SourcePool = { left: 0, center: 0, right: 0 };
  for (const s of data as { bias_security: BiasScore; access: string }[]) {
    if (s.access === "none") continue; // מקור שלא נשאב לא יכול לסקר
    pool[biasBucket(s.bias_security)] += 1;
  }
  return pool;
}

async function getClusters(): Promise<FeedData> {
  let db;
  try {
    db = supabaseAnon(); // קריאה בלבד — service_role לא נדרש כאן
  } catch (e) {
    // env vars חסרים — תקלת הגדרה, לא תקלת נתונים
    console.error("getClusters config:", e);
    return { clusters: [], error: "config" };
  }

  const poolPromise = getSourcePool(db);
  const { data, error } = await db
    .from("clusters")
    .select(
      "id, representative_title, source_count, last_updated_at, topic, " +
        "articles(id, source_id, title, url, sources(id, name, url, rss_url, bias_security, sector, ownership, confidence))"
    )
    .gte("source_count", 2)
    .order("last_updated_at", { ascending: false })
    .limit(120);

  if (error) {
    console.error("getClusters:", error.message);
    return { clusters: [], error: "db" };
  }

  /* eslint-disable @typescript-eslint/no-explicit-any */
  const clusters: Cluster[] = (data || []).map((c: any) => ({
    id: c.id,
    representativeTitle: c.representative_title,
    sourceCount: c.source_count,
    lastUpdatedAt: c.last_updated_at,
    topic: c.topic ?? undefined,
    articles: (c.articles || []).map((a: any) => ({
      id: a.id,
      sourceId: a.source_id,
      title: a.title,
      url: a.url,
      publishedAt: "",
      source: {
        id: a.sources?.id,
        name: a.sources?.name,
        url: a.sources?.url,
        rssUrl: a.sources?.rss_url,
        biasSecurity: a.sources?.bias_security,
        sector: a.sources?.sector,
        ownership: a.sources?.ownership,
        confidence: a.sources?.confidence,
      },
    })),
  }));
  /* eslint-enable @typescript-eslint/no-explicit-any */

  return {
    clusters: clusters.sort((a, b) => trendingScore(b) - trendingScore(a)).slice(0, 60),
    pool: await poolPromise,
    error: null,
  };
}

export default async function Home() {
  const { clusters, pool, error } = await getClusters();
  const dateStr = new Date().toLocaleDateString("he-IL", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return (
    <>
      {/* ה-masthead בתוך container; סרגל הנושאים של Feed הוא ברוחב מלא כדי
          שהרקע שלו ייצמד לקצוות המסך כשהוא דביק. */}
      <div className="container">
        <header className="masthead">
          <div className="masthead-kicker">כל נקודות המבט · מקור אחד</div>
          <h1 className="masthead-title">כל הצדדים</h1>
          <p className="masthead-tagline">אותו אירוע, כפי שכל צד מספר אותו</p>
          <div className="masthead-date">{dateStr}</div>
        </header>
      </div>

      {error ? (
        <div className="container content">
          <div className="notice notice-error" role="alert">
            <strong>הפיד לא זמין כרגע.</strong>
            <span>
              {error === "config"
                ? "האתר לא מוגדר נכון — חסרים פרטי החיבור למסד הנתונים."
                : "לא הצלחנו להתחבר למסד הנתונים. זו תקלה זמנית — נסו לרענן בעוד כמה דקות."}
            </span>
          </div>
        </div>
      ) : (
        <Feed clusters={clusters} pool={pool} />
      )}
    </>
  );
}
