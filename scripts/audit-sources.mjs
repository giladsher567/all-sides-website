// בדיקת אמינות מקיפה לכל מקור: טריוּת + נפח + איכות תוכן (LLM) + השתתפות (DB).
// הרצה: node scripts/audit-sources.mjs   (או npm run audit)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { XMLParser } from "fast-xml-parser";
import { createClient } from "@supabase/supabase-js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
for (const l of fs.readFileSync(path.join(ROOT, ".env.local"), "utf8").split("\n")) {
  const m = l.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
  if (m) process.env[m[1]] = m[2].trim();
}
const KEY = process.env.GEMINI_API_KEY;
const LLM = "gemini-flash-lite-latest";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const parser = new XMLParser({ ignoreAttributes: false });
const clean = (s) => (typeof s === "string" ? s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() : "");
const stripGnews = (t) => t.replace(/\s+[-–—]\s+[^-–—]+$/u, "").trim();
const now = Date.now();

async function fetchFeed(url) {
  const r = await fetch(url, { headers: { "User-Agent": UA }, redirect: "follow", signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  const doc = parser.parse(await r.text());
  let items = doc?.rss?.channel?.item ?? doc?.channel?.item ?? [];
  if (!Array.isArray(items)) items = [items];
  const gnews = url.includes("news.google.com");
  return items
    .map((it) => ({
      title: gnews ? stripGnews(clean(it?.title)) : clean(it?.title),
      url: typeof it?.link === "string" ? it.link.trim() : "",
      date: it?.pubDate ? new Date(it.pubDate).getTime() : null,
    }))
    .filter((x) => x.title && x.url);
}

// סיווג LLM: כמה מהכותרות הן חדשות קשות (מתוך המדגם)
async function hardNewsRatio(titles) {
  const sample = titles.slice(0, 20);
  const list = sample.map((t, i) => `${i + 1}. ${t}`).join("\n");
  const prompt = `להלן ${sample.length} כותרות מאתר חדשות ישראלי. כמה מהן "חדשות קשות" (פוליטיקה, ביטחון, כלכלה, משפט, חברה, יחסי חוץ) לעומת "רך" (בידור, לייפסטייל, ספורט, אוכל, הורוסקופ, רכילות, טיפים)? ענה במספר שלם בלבד — כמה חדשות קשות מתוך ${sample.length}.\n\n${list}`;
  for (let a = 0; a < 4; a++) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${LLM}:generateContent?key=${KEY}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
    });
    if (res.status === 429) { await new Promise((r) => setTimeout(r, 4000 * (a + 1))); continue; }
    if (!res.ok) return null;
    const j = await res.json();
    const n = parseInt((j.candidates?.[0]?.content?.parts?.[0]?.text ?? "").match(/\d+/)?.[0] ?? "");
    return isNaN(n) ? null : Math.round((n / sample.length) * 100);
  }
  return null;
}

const feedUrls = (u) => {
  if (Array.isArray(u)) return u; // sources.json כבר מכיל מערך native
  try { const p = JSON.parse(u); return Array.isArray(p) ? p : [u]; } catch { return [u]; }
};
const ageStr = (ms) => (ms == null ? "?" : ms < 3600000 ? `${Math.round(ms / 60000)}דק'` : ms < 172800000 ? `${(ms / 3600000).toFixed(1)}ש'` : `${(ms / 86400000).toFixed(1)}ימים`);

async function main() {
  const sources = JSON.parse(fs.readFileSync(path.join(ROOT, "lib", "sources.json"), "utf8")).filter((s) => s.active);

  // השתתפות מה-DB: בכמה אשכולות מרובי-מקורות כל מקור מופיע
  const participation = {};
  try {
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const srcName = Object.fromEntries((await db.from("sources").select("id,name")).data.map((s) => [s.id, s.name]));
    const multi = new Set((await db.from("clusters").select("id").gte("source_count", 2)).data.map((c) => c.id));
    const perSrc = {};
    const { data: arts } = await db.from("articles").select("source_id,cluster_id").limit(5000);
    for (const a of arts || []) if (multi.has(a.cluster_id)) (perSrc[srcName[a.source_id]] ??= new Set()).add(a.cluster_id);
    for (const [n, set] of Object.entries(perSrc)) participation[n] = set.size;
  } catch (e) { console.log("(אזהרה: לא ניתן לקרוא השתתפות מה-DB:", e.message, ")\n"); }

  console.log("בודק " + sources.length + " מקורות (שאיבה + סיווג LLM)...\n");
  const results = [];
  for (const s of sources) {
    const rec = { name: s.name, bias: s.bias_security, count: 0, newest: null, span: null, hard: null, part: participation[s.name] ?? 0 };
    const seen = new Set();
    const titles = [];
    let newest = 0, oldest = Infinity;
    for (const u of feedUrls(s.rss_url)) {
      try {
        for (const it of await fetchFeed(u)) {
          if (seen.has(it.url)) continue; seen.add(it.url);
          titles.push(it.title);
          if (it.date) { newest = Math.max(newest, it.date); oldest = Math.min(oldest, it.date); }
        }
      } catch { /* פיד יחיד נכשל */ }
    }
    rec.count = titles.length;
    rec.newest = newest ? now - newest : null;
    rec.span = newest && oldest < Infinity ? newest - oldest : null;
    if (titles.length) rec.hard = await hardNewsRatio(titles);
    results.push(rec);
    process.stdout.write(".");
  }
  console.log("\n");

  // דוח
  const verdict = (r) => {
    const issues = [];
    if (r.count === 0) return "✗ פיד לא עובד";
    if (r.newest != null && r.newest > 48 * 3600000) issues.push("תקוע");
    if (r.hard != null && r.hard < 50) issues.push(`רך (${r.hard}% קשות)`);
    if (r.part === 0) issues.push("לא משתתף");
    return issues.length ? "⚠️ " + issues.join(", ") : "✓ אמין";
  };
  const biasName = (b) => (b < 0 ? "שמאל" : b > 0 ? "ימין" : "מרכז");

  console.log("מקור".padEnd(14) + "| צד  | נפח | טרי    | טווח   | קשות | משתתף | הערכה");
  console.log("-".repeat(88));
  for (const r of results.sort((a, b) => a.bias - b.bias || (b.part - a.part))) {
    console.log(
      r.name.padEnd(14) + "| " + biasName(r.bias).padEnd(4) + "| " +
      String(r.count).padStart(3) + " | " + ageStr(r.newest).padStart(6) + " | " +
      ageStr(r.span).padStart(6) + " | " + (r.hard == null ? "?" : r.hard + "%").padStart(4) + " | " +
      String(r.part).padStart(5) + " | " + verdict(r)
    );
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
