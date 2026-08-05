import { XMLParser } from "fast-xml-parser";

// כתבה גולמית שנשלפה מפיד RSS (לפני שיוך למקור/אשכול).
export interface RawArticle {
  title: string;
  url: string;
  summary?: string;
  publishedAt?: string; // ISO
}

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/120.0 Safari/537.36";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
});

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

function clean(s: unknown): string {
  if (typeof s !== "string") return "";
  // הסרת תגי HTML + פענוח ישויות + כיווץ רווחים
  return decodeEntities(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

// Google News מוסיף " - שם העיתון" בסוף כל כותרת — מנקים.
function stripGnews(t: string): string {
  return t.replace(/\s+[-–—]\s+[^-–—]+$/u, "").trim();
}

function toIso(pubDate: unknown): string | undefined {
  if (typeof pubDate !== "string") return undefined;
  const d = new Date(pubDate);
  return isNaN(d.getTime()) ? undefined : d.toISOString();
}

// מושך פיד עם עד 3 ניסיונות — שאיבות בודדות נכשלות רגעית (CDN/רשת), ו-retry
// מונע ממקור שלם ליפול מסבב בגלל כשל חולף.
async function fetchWithRetry(rssUrl: string): Promise<string> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(rssUrl, {
        headers: { "User-Agent": UA },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text(); // fetch מפענח UTF-8 כברירת מחדל
    } catch (e) {
      lastErr = e;
      if (attempt < 2) await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    }
  }
  throw new Error(`fetch failed for ${rssUrl}: ${lastErr}`);
}

// מושך ומפרסר פיד RSS יחיד. gnews=true מנקה את סיומת שם העיתון מהכותרת.
export async function fetchFeed(
  rssUrl: string,
  opts: { gnews?: boolean } = {}
): Promise<RawArticle[]> {
  const xml = await fetchWithRetry(rssUrl);
  const doc = parser.parse(xml);

  // RSS 2.0: rss.channel.item  (item יכול להיות אובייקט יחיד או מערך)
  const channel = doc?.rss?.channel ?? doc?.channel;
  let items = channel?.item ?? [];
  if (!Array.isArray(items)) items = [items];

  const out: RawArticle[] = [];
  for (const it of items) {
    let title = clean(it?.title);
    if (opts.gnews) title = stripGnews(title);
    const url = typeof it?.link === "string" ? it.link.trim() : "";
    if (!title || !url) continue;
    out.push({
      title,
      url,
      summary: clean(it?.description) || undefined,
      publishedAt: toIso(it?.pubDate),
    });
  }
  return out;
}
