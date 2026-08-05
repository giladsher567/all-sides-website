// סקריפט בדיקה עצמאי: מושך RSS אמיתי → embeddings (Gemini) → clustering בזיכרון → הדפסה.
// צריך רק GEMINI_API_KEY (ב-.env.local). לא נוגע ב-Supabase.
// הרצה:  node scripts/test-clustering.mjs
//        node scripts/test-clustering.mjs --llm   (מדליק הכרעת LLM לאזור האפור)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { XMLParser } from "fast-xml-parser";
import { GoogleGenerativeAI } from "@google/generative-ai";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

// --- ספים (מכוונים על נתונים אמיתיים; זו בדיוק מטרת הבדיקה) ---
const SIM_MERGE = 0.8; // מעל → מיזוג אוטומטי
const SIM_NEW = 0.6; // מתחת → אשכול חדש
const TIME_WINDOW_HOURS = 48;
const USE_LLM = process.argv.includes("--llm");

const EMBED_MODEL = "text-embedding-004";
const LLM_MODEL = "gemini-2.0-flash";

// --- טעינת .env.local ידנית ---
function loadEnv() {
  const p = path.join(ROOT, ".env.local");
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
loadEnv();

const KEY = process.env.GEMINI_API_KEY;
if (!KEY) {
  console.error("חסר GEMINI_API_KEY ב-.env.local");
  process.exit(1);
}
const genAI = new GoogleGenerativeAI(KEY);

// --- RSS ---
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const parser = new XMLParser({ ignoreAttributes: false });

function clean(s) {
  return typeof s === "string"
    ? s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()
    : "";
}

async function fetchFeed(rssUrl) {
  const res = await fetch(rssUrl, {
    headers: { "User-Agent": UA },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xml = await res.text();
  const doc = parser.parse(xml);
  const channel = doc?.rss?.channel ?? doc?.channel;
  let items = channel?.item ?? [];
  if (!Array.isArray(items)) items = [items];
  const out = [];
  for (const it of items) {
    const title = clean(it?.title);
    const url = typeof it?.link === "string" ? it.link.trim() : "";
    if (title && url) out.push({ title, url });
  }
  return out;
}

// --- Gemini ---
async function embed(text) {
  const model = genAI.getGenerativeModel({ model: EMBED_MODEL });
  const r = await model.embedContent(text);
  return r.embedding.values;
}

async function sameEvent(a, b) {
  const model = genAI.getGenerativeModel({ model: LLM_MODEL });
  const prompt = `שתי כותרות מעיתונים ישראליים. האם הן מתארות את אותו אירוע חדשותי ספציפי? שים לב ששני צדדים פוליטיים עשויים לנסח אותו אירוע הפוך. ענה במילה אחת: כן או לא.\nא: ${a}\nב: ${b}`;
  const r = await model.generateContent(prompt);
  return r.response.text().trim().startsWith("כן");
}

function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  const d = Math.sqrt(na) * Math.sqrt(nb);
  return d === 0 ? 0 : dot / d;
}

const bucket = (bias) => (bias < 0 ? "left" : bias > 0 ? "right" : "center");

// --- ריצה ---
async function main() {
  const sources = JSON.parse(
    fs.readFileSync(path.join(ROOT, "lib", "sources.json"), "utf8")
  ).filter((s) => s.active);

  console.log(`שואב ${sources.length} מקורות פעילים...\n`);

  // 1. שאיבה
  const articles = [];
  for (const src of sources) {
    try {
      const items = await fetchFeed(src.rss_url);
      for (const it of items) articles.push({ ...it, src });
      console.log(`  ✓ ${src.name.padEnd(14)} ${items.length} כתבות`);
    } catch (e) {
      console.log(`  ✗ ${src.name.padEnd(14)} ${e.message}`);
    }
  }
  console.log(`\nסה"כ ${articles.length} כתבות. מייצר embeddings...`);

  // 2. embeddings
  for (const a of articles) {
    try { a.emb = await embed(a.title); }
    catch (e) { console.error(`embed נכשל: ${e.message}`); a.emb = null; }
  }
  const withEmb = articles.filter((a) => a.emb);
  console.log(`${withEmb.length} embeddings הצליחו.\n`);

  // 3. clustering online
  const clusters = [];
  let grayCount = 0;
  for (const a of withEmb) {
    let best = null, bestSim = -1;
    for (const c of clusters) {
      const sim = cosine(a.emb, c.centroid);
      if (sim > bestSim) { bestSim = sim; best = c; }
    }
    let joined = false;
    if (best) {
      if (bestSim >= SIM_MERGE) joined = true;
      else if (bestSim >= SIM_NEW) {
        grayCount++;
        joined = USE_LLM ? await sameEvent(a.title, best.articles[0].title) : true;
      }
    }
    if (joined) {
      best.articles.push(a);
      const n = best.articles.length;
      best.centroid = best.centroid.map((v, i) => (v * (n - 1) + a.emb[i]) / n);
    } else {
      clusters.push({ centroid: [...a.emb], articles: [a] });
    }
  }

  // 4. הדפסה — רק אשכולות עם 2+ מקורות ייחודיים
  const multi = clusters
    .map((c) => {
      const bySource = new Map();
      for (const a of c.articles) if (!bySource.has(a.src.name)) bySource.set(a.src.name, a);
      return { ...c, unique: [...bySource.values()] };
    })
    .filter((c) => c.unique.length >= 2)
    .sort((a, b) => b.unique.length - a.unique.length);

  console.log(`═══ ${multi.length} סיפורים עם כיסוי מרובה-מקורות ═══`);
  console.log(`(אזור אפור: ${grayCount} זוגות ${USE_LLM ? "→ הוכרעו ע\"י LLM" : "→ מוזגו אוטומטית; הרץ עם --llm להכרעה"})\n`);

  for (const c of multi) {
    const counts = { left: 0, center: 0, right: 0 };
    for (const a of c.unique) counts[bucket(a.src.bias_security)]++;
    const total = c.unique.length;
    const pct = (n) => Math.round((n / total) * 100);
    console.log(`▶ ${c.unique[0].title}`);
    console.log(`  ${total} מקורות | שמאל ${pct(counts.left)}% · מרכז ${pct(counts.center)}% · ימין ${pct(counts.right)}%`);
    for (const side of ["left", "center", "right"]) {
      for (const a of c.unique.filter((x) => bucket(x.src.bias_security) === side)) {
        const tag = { left: "שמאל", center: "מרכז", right: "ימין" }[side];
        console.log(`    [${tag}] ${a.src.name}: ${a.title}`);
      }
    }
    console.log("");
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
