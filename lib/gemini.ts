// גישה ל-Gemini דרך REST ישיר (ה-SDK הישן @google/generative-ai פונה ל-endpoint
// מיושן ונכשל על generateContent). המפתח מגיע מ-env בלבד (GEMINI_API_KEY).
// שמות המודלים והספים אומתו על נתונים אמיתיים ב-scripts/test-clustering.mjs.

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const EMBED_MODEL = "gemini-embedding-001";
export const EMBED_DIMS = 768; // תואם vector(768) בסכמת ה-DB
const LLM_MODEL = "gemini-flash-lite-latest";

function key(): string {
  const k = process.env.GEMINI_API_KEY;
  if (!k) throw new Error("Missing GEMINI_API_KEY");
  return k;
}

// embeddings ב-batch (עד 100 בבקשה). מחזיר וקטור לכל טקסט, באותו סדר.
export async function batchEmbed(texts: string[]): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 100) {
    const chunk = texts.slice(i, i + 100);
    const res = await fetch(`${BASE}/${EMBED_MODEL}:batchEmbedContents?key=${key()}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        requests: chunk.map((t) => ({
          model: `models/${EMBED_MODEL}`,
          content: { parts: [{ text: t }] },
          outputDimensionality: EMBED_DIMS,
        })),
      }),
    });
    if (!res.ok) throw new Error(`embed HTTP ${res.status}: ${await res.text()}`);
    const j = await res.json();
    for (const e of j.embeddings) out.push(e.values);
  }
  return out;
}

// embedding יחיד.
export async function embed(text: string): Promise<number[]> {
  return (await batchEmbed([text]))[0];
}

// טקסונומיית הנושאים לניווט (חייבת להתאים לסרגל ב-UI).
export const TOPICS = [
  "פוליטיקה",
  "ביטחון",
  "חוץ",
  "כלכלה",
  "משפט",
  "פנים",
  "ספורט",
  "תרבות ובידור",
] as const;
export type Topic = (typeof TOPICS)[number] | "אחר";

async function llm(prompt: string): Promise<string> {
  const body = JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] });
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(`${BASE}/${LLM_MODEL}:generateContent?key=${key()}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw new Error(`LLM HTTP ${res.status}: ${await res.text()}`);
    const j = await res.json();
    return (j.candidates?.[0]?.content?.parts?.[0]?.text ?? "").trim();
  }
  throw new Error("LLM rate-limited after retries");
}

// סיווג נושא ל-batch כותרות (זול — כמה עשרות בקריאה). מחזיר Topic לכל כותרת, לפי הסדר.
export async function batchClassifyTopics(titles: string[]): Promise<Topic[]> {
  const out: Topic[] = [];
  const valid = new Set<string>([...TOPICS, "אחר"]);
  for (let i = 0; i < titles.length; i += 25) {
    const chunk = titles.slice(i, i + 25);
    const list = chunk.map((t, k) => `${k + 1}. ${t}`).join("\n");
    const prompt = `סווג כל כותרת חדשותית לקטגוריה אחת (בחר את הספציפית ביותר):
פוליטיקה (כנסת, ממשלה, בחירות, מפלגות), ביטחון (צה"ל, מלחמה, טרור, פיגועים, מתיחות ואלימות בשטחים), חוץ (אירועים ויחסים בעולם), כלכלה (עסקים, שוק, מחירים), משפט (בתי משפט, חקירות, פלילים), פנים (אירועים מקומיים בישראל: תאונות, אסונות, מזג אוויר, חברה), ספורט, תרבות ובידור, אחר.
החזר שורה לכל כותרת בפורמט "מספר. קטגוריה" בלבד, בלי הסבר.\n\n${list}`;
    const txt = await llm(prompt);
    const parsed: Record<number, Topic> = {};
    for (const line of txt.split("\n")) {
      const m = line.match(/^\s*(\d+)[.):]\s*(.+?)\s*$/);
      if (m) {
        const cat = m[2].trim();
        parsed[+m[1]] = (valid.has(cat) ? cat : "אחר") as Topic;
      }
    }
    for (let k = 0; k < chunk.length; k++) out.push(parsed[k + 1] ?? "אחר");
  }
  return out;
}

// הכרעת "אזור אפור": האם שתי הכותרות מתארות את אותו אירוע? (עם retry ל-429)
export async function sameEvent(titleA: string, titleB: string): Promise<boolean> {
  const prompt = `שתי כותרות מעיתונים ישראליים. האם הן מתארות את אותו אירוע חדשותי ספציפי? שים לב ששני צדדים פוליטיים עשויים לנסח אותו אירוע הפוך. ענה במילה אחת: כן או לא.\nא: ${titleA}\nב: ${titleB}`;
  const body = JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] });
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(`${BASE}/${LLM_MODEL}:generateContent?key=${key()}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw new Error(`LLM HTTP ${res.status}: ${await res.text()}`);
    const j = await res.json();
    const txt = (j.candidates?.[0]?.content?.parts?.[0]?.text ?? "").trim();
    return txt.startsWith("כן");
  }
  throw new Error("LLM rate-limited after retries");
}
