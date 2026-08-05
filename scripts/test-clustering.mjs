// סקריפט בדיקה/כיול עצמאי: RSS אמיתי → embeddings (Gemini) → clustering בזיכרון → הדפסה.
// צריך רק GEMINI_API_KEY (ב-.env.local). לא נוגע ב-Supabase.
// embeddings נשמרים במטמון (scripts/.emb-cache.json) — כיול חוזר לא עולה כלום.
//
// הרצה:
//   node scripts/test-clustering.mjs            clustering רגיל
//   node scripts/test-clustering.mjs --diag     מצב אבחון: הזוגות הכי דומים + היסטוגרמה
//   node scripts/test-clustering.mjs --llm      הכרעת LLM לאזור האפור
//   MERGE=0.86 NEW=0.82 node scripts/... [--...] דריסת ספים

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { XMLParser } from "fast-xml-parser";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

const SIM_MERGE = Number(process.env.MERGE ?? 0.9); // מעל → מיזוג אוטומטי
const SIM_NEW = Number(process.env.NEW ?? 0.78); // מתחת → אשכול חדש; בין השניים = אזור אפור
const USE_LLM = process.argv.includes("--llm");
const DIAG = process.argv.includes("--diag");
const PROBE = (process.argv.find((a) => a.startsWith("--probe=")) || "").split("=")[1];
const STALE_HOURS = 48; // מעל זה — פיד חשוד כתקוע (עיתונות דעה איטית עשויה לחרוג לגיטימית)

const EMBED_MODEL = "gemini-embedding-001";
const EMBED_DIMS = 768;
const LLM_MODEL = "gemini-flash-lite-latest";
const CACHE_PATH = path.join(__dirname, ".emb-cache.json");

// --- env ---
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
if (!KEY) { console.error("חסר GEMINI_API_KEY ב-.env.local"); process.exit(1); }

// --- RSS ---
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const parser = new XMLParser({ ignoreAttributes: false });
function decodeEntities(s) {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}
const clean = (s) =>
  typeof s === "string"
    ? decodeEntities(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim()
    : "";
// Google News מוסיף " - שם העיתון" בסוף כל כותרת — מנקים.
const stripGnews = (t) => t.replace(/\s+[-–—]\s+[^-–—]+$/u, "").trim();

async function fetchFeed(rssUrl) {
  const res = await fetch(rssUrl, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const doc = parser.parse(await res.text());
  const channel = doc?.rss?.channel ?? doc?.channel;
  let items = channel?.item ?? [];
  if (!Array.isArray(items)) items = [items];
  const out = [];
  for (const it of items) {
    const title = clean(it?.title);
    const url = typeof it?.link === "string" ? it.link.trim() : "";
    const date = it?.pubDate ? new Date(it.pubDate).getTime() : null;
    if (title && url) out.push({ title, url, date });
  }
  return out;
}

// --- embeddings עם מטמון ---
function loadCache() {
  try { return JSON.parse(fs.readFileSync(CACHE_PATH, "utf8")); } catch { return {}; }
}
async function batchEmbed(texts) {
  const cache = loadCache();
  const missing = [...new Set(texts.filter((t) => !cache[t]))];
  if (missing.length) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${EMBED_MODEL}:batchEmbedContents?key=${KEY}`;
    for (let i = 0; i < missing.length; i += 100) {
      const chunk = missing.slice(i, i + 100);
      const body = {
        requests: chunk.map((t) => ({
          model: `models/${EMBED_MODEL}`,
          content: { parts: [{ text: t }] },
          outputDimensionality: EMBED_DIMS,
        })),
      };
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`embed HTTP ${res.status}: ${await res.text()}`);
      const j = await res.json();
      j.embeddings.forEach((e, k) => { cache[chunk[k]] = e.values; });
    }
    fs.writeFileSync(CACHE_PATH, JSON.stringify(cache));
    console.log(`  (${missing.length} embeddings חדשים, השאר מהמטמון)`);
  } else {
    console.log(`  (הכל מהמטמון)`);
  }
  return texts.map((t) => cache[t]);
}

async function sameEvent(a, b) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${LLM_MODEL}:generateContent?key=${KEY}`;
  const prompt = `שתי כותרות מעיתונים ישראליים. האם הן מתארות את אותו אירוע חדשותי ספציפי? שים לב ששני צדדים פוליטיים עשויים לנסח אותו אירוע הפוך. ענה במילה אחת: כן או לא.\nא: ${a}\nב: ${b}`;
  const body = { contents: [{ parts: [{ text: prompt }] }] };
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.status === 429) { await new Promise((r) => setTimeout(r, 4000 * (attempt + 1))); continue; }
    if (!res.ok) throw new Error(`LLM HTTP ${res.status}: ${await res.text()}`);
    const j = await res.json();
    const txt = (j.candidates?.[0]?.content?.parts?.[0]?.text ?? "").trim();
    return txt.startsWith("כן");
  }
  throw new Error("LLM rate-limited after retries");
}

function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  const d = Math.sqrt(na) * Math.sqrt(nb);
  return d === 0 ? 0 : dot / d;
}
const bucket = (bias) => (bias < 0 ? "left" : bias > 0 ? "right" : "center");
const TAG = { left: "שמאל", center: "מרכז", right: "ימין" };

async function main() {
  const sources = JSON.parse(fs.readFileSync(path.join(ROOT, "lib", "sources.json"), "utf8"))
    .filter((s) => s.active);
  console.log(`שואב ${sources.length} מקורות פעילים...\n`);

  const articles = [];
  for (const src of sources) {
    const urls = Array.isArray(src.rss_url) ? src.rss_url : [src.rss_url];
    const seen = new Set();
    let count = 0;
    for (const u of urls) {
      try {
        for (const it of await fetchFeed(u)) {
          if (seen.has(it.url)) continue; // דה-דופ בין קטגוריות של אותו מקור
          seen.add(it.url);
          const title = src.gnews ? stripGnews(it.title) : it.title;
          articles.push({ ...it, title, src });
          count++;
        }
      } catch (e) { /* פיד יחיד נכשל — ממשיכים לשאר */ }
    }
    console.log(count ? `  ✓ ${src.name.padEnd(14)} ${count}` : `  ✗ ${src.name.padEnd(14)} כל הפידים נכשלו`);
  }
  // === דוח טריוּת — מתריע על פיד תקוע (כמו N12 שהיה בן 17 יום) ===
  console.log("\n=== טריוּת פידים ===");
  const bySrc = {};
  for (const a of articles) (bySrc[a.src.name] ??= []).push(a.date);
  let staleCount = 0;
  for (const src of sources) {
    const ds = (bySrc[src.name] || []).filter(Boolean);
    if (!ds.length) { console.log(`  ? ${src.name.padEnd(14)} אין תאריכים`); continue; }
    const ageH = (Date.now() - Math.max(...ds)) / 3600000;
    const stale = ageH > STALE_HOURS;
    if (stale) staleCount++;
    const label = ageH < 1 ? `${Math.round(ageH * 60)}דק'` : ageH < 48 ? `${ageH.toFixed(1)}ש'` : `${(ageH / 24).toFixed(1)}ימים`;
    console.log(`  ${stale ? "⚠️" : "✓ "} ${src.name.padEnd(14)} newest: ${label}`);
  }
  if (staleCount) console.log(`  ⚠️ ${staleCount} פידים חשודים כתקועים (>${STALE_HOURS}ש') — בדוק אותם`);

  console.log(`\nסה"כ ${articles.length} כתבות. embeddings...`);
  const embs = await batchEmbed(articles.map((a) => a.title));
  articles.forEach((a, i) => { a.emb = embs[i]; });
  const A = articles.filter((a) => a.emb);
  console.log(`${A.length} embeddings.\n`);

  // === מצב אבחון: הזוגות הכי דומים + היסטוגרמה ===
  if (DIAG) {
    const pairs = [];
    for (let i = 0; i < A.length; i++)
      for (let j = i + 1; j < A.length; j++)
        pairs.push([cosine(A[i].emb, A[j].emb), i, j]);
    pairs.sort((a, b) => b[0] - a[0]);

    console.log("═══ 30 הזוגות הכי דומים (cosine) ═══");
    for (const [sim, i, j] of pairs.slice(0, 30)) {
      const cross = A[i].src.name !== A[j].src.name ? "⇄" : " ";
      console.log(`${sim.toFixed(3)} ${cross} [${A[i].src.name}] ${A[i].title}`);
      console.log(`         [${A[j].src.name}] ${A[j].title}\n`);
    }
    const buckets = {};
    for (const [sim] of pairs) {
      const b = (Math.floor(sim * 20) / 20).toFixed(2);
      buckets[b] = (buckets[b] || 0) + 1;
    }
    console.log("═══ היסטוגרמת cosine (כל הזוגות) ═══");
    for (const k of Object.keys(buckets).sort())
      console.log(`  ${k}: ${"█".repeat(Math.ceil(buckets[k] / 40))} ${buckets[k]}`);
    return;
  }

  // === clustering online ===
  const clusters = [];
  let gray = 0;
  for (const a of A) {
    let best = null, bestSim = -1;
    for (const c of clusters) {
      const sim = cosine(a.emb, c.centroid);
      if (sim > bestSim) { bestSim = sim; best = c; }
    }
    let join = false;
    if (best) {
      if (bestSim >= SIM_MERGE) join = true;
      else if (bestSim >= SIM_NEW) { gray++; join = USE_LLM ? await sameEvent(a.title, best.articles[0].title) : false; }
    }
    if (join) {
      best.articles.push(a);
      const n = best.articles.length;
      best.centroid = best.centroid.map((v, i) => (v * (n - 1) + a.emb[i]) / n);
    } else {
      clusters.push({ centroid: [...a.emb], articles: [a] });
    }
  }

  // === בדיקת כיסוי (recall): אירוע ידוע → כמה מקורות ובכמה אשכולות ===
  if (PROBE) {
    clusters.forEach((c, ci) => c.articles.forEach((a) => (a._ci = ci)));
    const hits = A.filter((a) => a.title.includes(PROBE));
    const srcs = new Set(hits.map((a) => a.src.name));
    const cis = [...new Set(hits.map((a) => a._ci))];
    console.log(`\n=== בדיקת כיסוי: "${PROBE}" ===`);
    console.log(`${hits.length} כתבות מ-${srcs.size} מקורות, ב-${cis.length} אשכולות (אידיאלי: 1)`);
    if (cis.length > 1) console.log(`⚠️ פוצל ל-${cis.length} אשכולות — פספוס recall (כדאי --llm או סף NEW נמוך יותר)`);
    for (const ci of cis) {
      console.log(`\n  אשכול #${ci}:`);
      for (const a of hits.filter((x) => x._ci === ci))
        console.log(`    [${TAG[bucket(a.src.bias_security)]}] ${a.src.name}: ${a.title}`);
    }
    return;
  }

  const multi = clusters
    .map((c) => {
      const by = new Map();
      for (const a of c.articles) if (!by.has(a.src.name)) by.set(a.src.name, a);
      return { unique: [...by.values()] };
    })
    .filter((c) => c.unique.length >= 2)
    .sort((a, b) => b.unique.length - a.unique.length);

  // כתיבת snapshot ל-UI (בלי DB) — הדף קורא מ-lib/snapshot.json
  const slug = (s) => s.replace(/[^\w֐-׿]+/g, "-");
  const snapshot = multi.map((c, ci) => {
    // representativeTitle: הכותרת מהמקור הכי קרוב למרכז (docs/02)
    const central = [...c.unique].sort(
      (a, b) => Math.abs(a.src.bias_security) - Math.abs(b.src.bias_security)
    )[0];
    return {
      id: "c" + ci,
      representativeTitle: central.title,
      sourceCount: c.unique.length,
      lastUpdatedAt: new Date().toISOString(),
      articles: c.unique.map((a, ai) => ({
        id: `c${ci}-a${ai}`,
        sourceId: slug(a.src.name),
        source: {
          id: slug(a.src.name), name: a.src.name, url: a.src.url, rssUrl: a.src.rss_url,
          biasSecurity: a.src.bias_security, sector: a.src.sector,
          ownership: a.src.ownership, confidence: a.src.confidence,
        },
        title: a.title, url: a.url, publishedAt: "",
      })),
    };
  });
  fs.writeFileSync(path.join(ROOT, "lib", "snapshot.json"), JSON.stringify(snapshot, null, 2));
  console.log(`\nנכתב snapshot: ${snapshot.length} סיפורים → lib/snapshot.json`);

  console.log(`ספים: MERGE=${SIM_MERGE} NEW=${SIM_NEW} | אזור אפור: ${gray} ${USE_LLM ? "(LLM הכריע)" : "(→ אשכול חדש; --llm להכרעה)"}`);
  console.log(`═══ ${multi.length} סיפורים עם כיסוי מרובה-מקורות ═══\n`);
  for (const c of multi) {
    const counts = { left: 0, center: 0, right: 0 };
    for (const a of c.unique) counts[bucket(a.src.bias_security)]++;
    const total = c.unique.length;
    const pct = (n) => Math.round((n / total) * 100);
    console.log(`▶ ${c.unique[0].title}`);
    console.log(`  ${total} מקורות | שמאל ${pct(counts.left)}% · מרכז ${pct(counts.center)}% · ימין ${pct(counts.right)}%`);
    for (const side of ["left", "center", "right"])
      for (const a of c.unique.filter((x) => bucket(x.src.bias_security) === side))
        console.log(`    [${TAG[side]}] ${a.src.name}: ${a.title}`);
    console.log("");
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
