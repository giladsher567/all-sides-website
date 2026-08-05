import { RawArticle } from "./rss";

// גירוד ערוצי טלגרם ציבוריים דרך תצוגת ה-HTML של t.me/s/<channel> (אין RSS).
// כל הודעה = "כתבה": הטקסט הוא הכותרת, ה-permalink הוא הקישור.

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/120.0 Safari/537.36";

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

function clean(html: string): string {
  return decodeEntities(html.replace(/<br\s*\/?>/g, " ").replace(/<[^>]*>/g, ""))
    .replace(/\s+/g, " ")
    .trim();
}

// הסרת ספירת ריאקציות בסוף (אימוג'י + מספר, חוזר) שדלף מה-footer
function stripReactions(t: string): string {
  return t.replace(/(\s*[\p{Extended_Pictographic}☀-➿]+\s*\d+)+\s*$/u, "").trim();
}

// מסנן הודעות שאינן חדשות (פרסומות)
function isAd(t: string): boolean {
  return /תוכן שיווקי|בשיתוף|פרסום|מבצע בלעדי|קוד קופון/.test(t);
}

export async function fetchTelegram(channel: string): Promise<RawArticle[]> {
  const res = await fetch(`https://t.me/s/${channel}`, {
    headers: { "User-Agent": UA },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for tg:${channel}`);
  const html = await res.text();

  const blocks = html.split("tgme_widget_message_wrap").slice(1);
  const out: RawArticle[] = [];
  for (const b of blocks) {
    const post = b.match(/data-post="([^"]+)"/)?.[1];
    const date = b.match(/datetime="([^"]+)"/)?.[1];
    const raw = b.match(
      /<div class="tgme_widget_message_text js-message_text"[^>]*>(.*?)<\/div>/s
    )?.[1];
    if (!post || !raw) continue;

    // כותרת = השורה הראשונה (הליד/הכותרת המודגשת), מקוצרת — קרובה יותר לסגנון כותרת RSS
    const lines = raw
      .split(/<br\s*\/?>/i)
      .map((s) => clean(s).replace(/^[*_~]+|[*_~]+$/g, "").trim())
      .filter(Boolean);
    if (!lines.length) continue;
    let title = lines[0];
    if (title.length < 25 && lines[1]) title = `${title} ${lines[1]}`.trim(); // שורה ראשונה קצרה מדי
    title = stripReactions(title);
    if (title.length < 15 || isAd(title)) continue; // דלג על ריק/קצר/פרסומות
    if (title.length > 140) title = title.slice(0, 140).trim() + "…";

    out.push({
      title,
      url: `https://t.me/${post}`,
      publishedAt: date || undefined,
    });
  }
  return out;
}
