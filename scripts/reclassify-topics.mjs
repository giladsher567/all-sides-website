// סיווג-מחדש של נושאים לאשכולות מרובי-מקורות הקיימים (בלי שאיבה חוזרת).
// שימושי אחרי שינוי הטקסונומיה. הרצה: node scripts/reclassify-topics.mjs

import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";

for (const l of fs.readFileSync(".env.local", "utf8").split("\n")) {
  const m = l.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
  if (m) process.env[m[1]] = m[2].trim();
}
const KEY = process.env.GEMINI_API_KEY;
const LLM = "gemini-flash-lite-latest";
const TOPICS = ["פוליטיקה", "ביטחון", "חוץ", "כלכלה", "משפט", "פנים", "ספורט", "תרבות ובידור"];
const valid = new Set([...TOPICS, "אחר"]);

async function classify(titles) {
  const out = [];
  for (let i = 0; i < titles.length; i += 25) {
    const chunk = titles.slice(i, i + 25);
    const list = chunk.map((t, k) => `${k + 1}. ${t}`).join("\n");
    const prompt = `סווג כל כותרת חדשותית לקטגוריה אחת (בחר את הספציפית ביותר):
פוליטיקה (כנסת, ממשלה, בחירות, מפלגות), ביטחון (צה"ל, מלחמה, טרור, פיגועים, מתיחות ואלימות בשטחים), חוץ (אירועים ויחסים בעולם), כלכלה (עסקים, שוק, מחירים), משפט (בתי משפט, חקירות, פלילים), פנים (אירועים מקומיים בישראל: תאונות, אסונות, מזג אוויר, חברה), ספורט, תרבות ובידור, אחר.
החזר שורה לכל כותרת בפורמט "מספר. קטגוריה" בלבד.\n\n${list}`;
    let txt = "";
    for (let a = 0; a < 4; a++) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${LLM}:generateContent?key=${KEY}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
      });
      if (res.status === 429) { await new Promise((r) => setTimeout(r, 4000 * (a + 1))); continue; }
      const j = await res.json();
      txt = j.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      break;
    }
    const parsed = {};
    for (const line of txt.split("\n")) {
      const m = line.match(/^\s*(\d+)[.):]\s*(.+?)\s*$/);
      if (m) parsed[+m[1]] = valid.has(m[2].trim()) ? m[2].trim() : "אחר";
    }
    for (let k = 0; k < chunk.length; k++) out.push(parsed[k + 1] ?? "אחר");
  }
  return out;
}

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data } = await db.from("clusters").select("id, representative_title").gte("source_count", 2);
console.log(`מסווג מחדש ${data.length} אשכולות...`);
const topics = await classify(data.map((c) => c.representative_title));
for (let i = 0; i < data.length; i++) {
  await db.from("clusters").update({ topic: topics[i] }).eq("id", data[i].id);
}
const counts = {};
topics.forEach((t) => (counts[t] = (counts[t] || 0) + 1));
console.log("✓ הושלם. התפלגות חדשה:", JSON.stringify(counts));
