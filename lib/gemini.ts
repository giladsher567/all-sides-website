import { GoogleGenerativeAI } from "@google/generative-ai";

// לקוח Gemini ל-embeddings ולהכרעת "אזור אפור" ב-clustering.
// המפתח מגיע מ-env בלבד (GEMINI_API_KEY).

function client() {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("Missing GEMINI_API_KEY");
  return new GoogleGenerativeAI(key);
}

const EMBED_MODEL = "text-embedding-004"; // 768 מימדים, תומך עברית
const DECIDE_MODEL = "gemini-1.5-flash"; // זול; רק להכרעת מקרי גבול

// ממיר כותרת (+תקציר) לוקטור embedding.
export async function embed(text: string): Promise<number[]> {
  const model = client().getGenerativeModel({ model: EMBED_MODEL });
  const res = await model.embedContent(text);
  return res.embedding.values;
}

// הכרעת LLM לאזור האפור: האם שתי הכותרות מתארות את אותו אירוע?
export async function sameEvent(titleA: string, titleB: string): Promise<boolean> {
  const model = client().getGenerativeModel({ model: DECIDE_MODEL });
  const prompt = `שתי הכותרות הבאות מעיתונים ישראליים. האם הן מתארות את אותו אירוע חדשותי ספציפי? שים לב: שני צדדים פוליטיים עשויים לנסח את אותו אירוע בצורה הפוכה לגמרי. ענה במילה אחת בלבד: כן או לא.

כותרת א: ${titleA}
כותרת ב: ${titleB}`;
  const res = await model.generateContent(prompt);
  const answer = res.response.text().trim();
  return answer.startsWith("כן");
}
