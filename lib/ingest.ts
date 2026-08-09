// ה-ingestion החי: מושך RSS → מטמיע → online clustering → שומר ל-Supabase.
// נקרא מ-/api/ingest (מוגן בטוקן). ראה docs/01 לפייפליין ולספים.

import { supabaseAdmin } from "./supabase";
import { fetchFeed, RawArticle } from "./rss";
import { fetchTelegram } from "./telegram";
import { batchEmbed, sameEvent, batchClassifyTopics } from "./gemini";
import { cosine, updateCentroid, SIM_MERGE, SIM_NEW, TIME_WINDOW_HOURS } from "./clustering";

interface SourceRow {
  id: string;
  name: string;
  rss_url: string;
  bias_security: number;
}

interface MemCluster {
  id: string | null; // null = חדש (טרם נשמר)
  centroid: number[];
  dirty: boolean;
  topic: string | null;
  members: { sourceId: string; bias: number; title: string; publishedAt: string | null }[];
  newArticles: NewArticle[]; // כתבות שהתווספו בריצה זו
}

interface NewArticle {
  sourceId: string;
  bias: number;
  title: string;
  url: string;
  summary?: string;
  publishedAt?: string;
  embedding: number[];
}

const vecToStr = (v: number[]) => `[${v.join(",")}]`;
const parseVec = (s: unknown): number[] =>
  typeof s === "string" ? JSON.parse(s) : Array.isArray(s) ? (s as number[]) : [];

// מקור עם ריבוי-פידים נשמר כ-JSON; אחרת מחרוזת בודדת
function feedUrls(rssUrl: string): string[] {
  try {
    const p = JSON.parse(rssUrl);
    return Array.isArray(p) ? p : [rssUrl];
  } catch {
    return [rssUrl];
  }
}

// בחירת כותרת מייצגת: המקור הכי קרוב למרכז; שובר שוויון = החדש ביותר
function pickRepresentative(members: MemCluster["members"]): string {
  return [...members].sort((a, b) => {
    const d = Math.abs(a.bias) - Math.abs(b.bias);
    if (d !== 0) return d;
    return (b.publishedAt || "").localeCompare(a.publishedAt || "");
  })[0].title;
}

export interface IngestResult {
  fetched: number;
  newArticles: number;
  grayLLM: number;
  clustersTouched: number;
  staleFeeds: string[];
}

export async function runIngestion(): Promise<IngestResult> {
  const db = supabaseAdmin();

  // 1. מקורות פעילים
  const { data: sources, error: srcErr } = await db
    .from("sources")
    .select("id, name, rss_url, bias_security")
    .eq("active", true);
  if (srcErr) throw new Error(`load sources: ${srcErr.message}`);
  const biasOf = new Map<string, number>(sources!.map((s) => [s.id, s.bias_security]));

  // 2. שאיבה
  const staleFeeds: string[] = [];
  const now = Date.now();
  const MAX_AGE_MS = 7 * 24 * 3600000; // פריטים ישנים מ-7 ימים = זבל (בעיקר תאריכים שגויים מ-Google News)
  const candidates: { src: SourceRow; a: RawArticle }[] = [];
  for (const src of sources as SourceRow[]) {
    const urls = feedUrls(src.rss_url);
    const seen = new Set<string>();
    let newest = 0;
    for (const u of urls) {
      try {
        // "tg:<channel>" = ערוץ טלגרם (גירוד HTML); אחרת RSS
        const items = u.startsWith("tg:")
          ? await fetchTelegram(u.slice(3))
          : await fetchFeed(u, { gnews: u.includes("news.google.com") });
        for (const a of items) {
          if (seen.has(a.url)) continue;
          seen.add(a.url);
          // דילוג על פריטי-זבל ישנים (תאריכים שגויים מ-Google News)
          if (a.publishedAt && now - new Date(a.publishedAt).getTime() > MAX_AGE_MS) continue;
          candidates.push({ src, a });
          if (a.publishedAt) newest = Math.max(newest, new Date(a.publishedAt).getTime());
        }
      } catch {
        /* פיד יחיד נכשל — ממשיכים */
      }
    }
    if (newest && (now - newest) / 3600000 > TIME_WINDOW_HOURS) staleFeeds.push(src.name);
  }

  // 3. סינון כתבות שכבר קיימות + דה-דופ גלובלי (url ייחודי).
  // שולפים את כל ה-url-ים הקיימים (עמוד-עמוד) — עמיד יותר מ-.in() עם url-ים ארוכים.
  const existing = new Set<string>();
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from("articles").select("url").range(from, from + PAGE - 1);
    if (error) throw new Error(`load existing urls: ${error.message}`);
    for (const r of data || []) existing.add(r.url);
    if (!data || data.length < PAGE) break;
  }
  const seenUrl = new Set<string>();
  const fresh = candidates.filter((c) => {
    if (existing.has(c.a.url) || seenUrl.has(c.a.url)) return false; // כבר ב-DB או כפילות בריצה
    seenUrl.add(c.a.url);
    return true;
  });
  if (fresh.length === 0) {
    return { fetched: candidates.length, newArticles: 0, grayLLM: 0, clustersTouched: 0, staleFeeds };
  }

  // 4. embeddings לכותרות החדשות
  const embs = await batchEmbed(fresh.map((c) => c.a.title));
  const incoming: NewArticle[] = fresh.map((c, i) => ({
    sourceId: c.src.id,
    bias: biasOf.get(c.src.id) ?? 0,
    title: c.a.title,
    url: c.a.url,
    summary: c.a.summary,
    publishedAt: c.a.publishedAt,
    embedding: embs[i],
  }));

  // 5. אשכולות אחרונים (חלון 48ש') כבסיס לשיוך.
  // חובה לעמד: PostgREST חוסם כל תשובה ב-1000 שורות (db-max-rows), ובלי עימוד
  // הקוד ראה 1000 מתוך ~1700 אשכולות פעילים — כתבה על סיפור מתמשך לא מצאה את
  // האשכול שלו ופתחה כפול. נמדדו 264 זוגות אשכולות עם דמיון >= SIM_MERGE שהיו
  // אמורים להתמזג. בנוסף, בקשות קטנות ותחומות לא נחתכות ב-statement timeout,
  // מה שהפיל שלוש ריצות. .order() נדרש לעימוד יציב — בלעדיו OFFSET יכול לדלג
  // על שורות או להחזירן פעמיים. אותו דפוס כמו סריקת ה-URL-ים בשלב 3.
  const cutoff = new Date(now - TIME_WINDOW_HOURS * 3600000).toISOString();
  const CL_PAGE = 1000;
  type ClusterRow = {
    id: string;
    centroid: unknown;
    topic?: string | null;
    articles?: { source_id: string; title: string; published_at: string | null }[];
  };
  const recent: ClusterRow[] = [];
  for (let from = 0; ; from += CL_PAGE) {
    const { data, error: clErr } = await db
      .from("clusters")
      .select("id, centroid, topic, articles(source_id, title, published_at)")
      .gte("last_updated_at", cutoff)
      .order("id")
      .range(from, from + CL_PAGE - 1);
    if (clErr) throw new Error(`load clusters: ${clErr.message}`);
    recent.push(...((data || []) as ClusterRow[]));
    if (!data || data.length < CL_PAGE) break;
  }

  const clusters: MemCluster[] = (recent || [])
    .filter((c) => c.centroid)
    .map((c) => ({
      id: c.id,
      centroid: parseVec(c.centroid),
      dirty: false,
      topic: (c as { topic?: string | null }).topic ?? null,
      members: (c.articles || []).map((a: { source_id: string; title: string; published_at: string | null }) => ({
        sourceId: a.source_id,
        bias: biasOf.get(a.source_id) ?? 0,
        title: a.title,
        publishedAt: a.published_at,
      })),
      newArticles: [],
    }));

  // 6. online clustering
  // תקציב קריאות LLM לריצה — חוסם זמן ריצה (מגבלת קצב + מגבלת פונקציה ב-Vercel).
  // מעל התקציב, אזור אפור מטופל שמרני (אשכול חדש). ריצות incremental (מעט כתבות) לא יגיעו לתקרה.
  const MAX_GRAY_LLM = 80;
  let grayLLM = 0;
  for (const art of incoming) {
    let best: MemCluster | null = null;
    let bestSim = -1;
    for (const c of clusters) {
      const sim = cosine(art.embedding, c.centroid);
      if (sim > bestSim) { bestSim = sim; best = c; }
    }
    let join = false;
    if (best) {
      if (bestSim >= SIM_MERGE) join = true;
      else if (bestSim >= SIM_NEW && grayLLM < MAX_GRAY_LLM) {
        grayLLM++;
        try { join = await sameEvent(art.title, best.members[0]?.title || ""); } catch { join = false; }
      }
    }
    if (join && best) {
      best.centroid = updateCentroid(best.centroid, best.members.length, art.embedding);
      best.members.push({ sourceId: art.sourceId, bias: art.bias, title: art.title, publishedAt: art.publishedAt || null });
      best.newArticles.push(art);
      best.dirty = true;
    } else {
      clusters.push({
        id: null,
        centroid: [...art.embedding],
        dirty: true,
        topic: null,
        members: [{ sourceId: art.sourceId, bias: art.bias, title: art.title, publishedAt: art.publishedAt || null }],
        newArticles: [art],
      });
    }
  }

  // 6b. סיווג נושא לאשכולות מרובי-מקורות שאין להם עדיין נושא (batch, זול)
  const uniqSources = (c: MemCluster) => new Set(c.members.map((m) => m.sourceId)).size;
  const needTopic = clusters.filter((c) => uniqSources(c) >= 2 && !c.topic);
  if (needTopic.length) {
    const topics = await batchClassifyTopics(needTopic.map((c) => pickRepresentative(c.members)));
    needTopic.forEach((c, i) => { c.topic = topics[i]; });
  }

  // 7. שמירה
  const nowIso = new Date(now).toISOString();
  const clusterIdFor = new Map<MemCluster, string>();
  let touched = 0;

  // 7a. אשכולות חדשים
  const newClusters = clusters.filter((c) => c.id === null);
  for (const c of newClusters) {
    const sourceCount = new Set(c.members.map((m) => m.sourceId)).size;
    const { data, error } = await db
      .from("clusters")
      .insert({
        representative_title: pickRepresentative(c.members),
        centroid: vecToStr(c.centroid),
        article_count: c.members.length,
        source_count: sourceCount,
        topic: c.topic,
        first_seen_at: nowIso,
        last_updated_at: nowIso,
      })
      .select("id")
      .single();
    if (error) throw new Error(`insert cluster: ${error.message}`);
    clusterIdFor.set(c, data.id);
    touched++;
  }

  // 7b. אשכולות קיימים שהתעדכנו
  for (const c of clusters.filter((c) => c.id && c.dirty)) {
    const sourceCount = new Set(c.members.map((m) => m.sourceId)).size;
    const { error } = await db
      .from("clusters")
      .update({
        representative_title: pickRepresentative(c.members),
        centroid: vecToStr(c.centroid),
        article_count: c.members.length,
        source_count: sourceCount,
        topic: c.topic,
        last_updated_at: nowIso,
      })
      .eq("id", c.id);
    if (error) throw new Error(`update cluster: ${error.message}`);
    touched++;
  }

  // 7c. הכנסת כל הכתבות החדשות עם cluster_id
  const rows = [];
  for (const c of clusters) {
    if (!c.newArticles.length) continue;
    const cid = c.id ?? clusterIdFor.get(c)!;
    for (const art of c.newArticles) {
      rows.push({
        source_id: art.sourceId,
        cluster_id: cid,
        title: art.title,
        url: art.url,
        summary: art.summary ?? null,
        published_at: art.publishedAt ?? null,
        // ה-embedding *לא* נשמר בכוונה. הוא נחוץ רק לחישוב שיוך האשכול,
        // שקורה כאן בזיכרון (שלב 6) — ואף שאילתה לא קוראת אותו בחזרה.
        // הזיכרון הסמנטי שנשמר בין ריצות הוא clusters.centroid.
        // שמירתו עלתה ~8.5MB ליום, 49% מגידול ה-DB.
      });
    }
  }
  for (let i = 0; i < rows.length; i += 200) {
    // upsert עם ignoreDuplicates — backstop: כפילות url בודדת לא תפיל את כל הריצה
    const { error } = await db
      .from("articles")
      .upsert(rows.slice(i, i + 200), { onConflict: "url", ignoreDuplicates: true });
    if (error) throw new Error(`insert articles: ${error.message}`);
  }

  return { fetched: candidates.length, newArticles: incoming.length, grayLLM, clustersTouched: touched, staleFeeds };
}
