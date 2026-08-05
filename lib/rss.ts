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

function clean(s: unknown): string {
  if (typeof s !== "string") return "";
  // הסרת תגי HTML מתקצירים + כיווץ רווחים
  return s
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function toIso(pubDate: unknown): string | undefined {
  if (typeof pubDate !== "string") return undefined;
  const d = new Date(pubDate);
  return isNaN(d.getTime()) ? undefined : d.toISOString();
}

// מושך ומפרסר פיד RSS יחיד. מחזיר מערך כתבות (או ריק בכישלון).
export async function fetchFeed(rssUrl: string): Promise<RawArticle[]> {
  const res = await fetch(rssUrl, {
    headers: { "User-Agent": UA },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${rssUrl}`);

  const xml = await res.text(); // fetch מפענח UTF-8 כברירת מחדל
  const doc = parser.parse(xml);

  // RSS 2.0: rss.channel.item  (item יכול להיות אובייקט יחיד או מערך)
  const channel = doc?.rss?.channel ?? doc?.channel;
  let items = channel?.item ?? [];
  if (!Array.isArray(items)) items = [items];

  const out: RawArticle[] = [];
  for (const it of items) {
    const title = clean(it?.title);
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
