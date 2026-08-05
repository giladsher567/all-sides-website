// לוגיקת ה-online clustering. ראה docs/01 + docs/02.
// זהו שלד — הפונקציות המסומנות TODO ייושמו בשלב ה-ingestion.

// ספים שאומתו על נתונים אמיתיים (scripts/test-clustering.mjs, יולי 2026).
// embeddings של עברית נוטים ל"רצפת דמיון" גבוהה, לכן הבנד גבוה יחסית.
// NEW הורד מ-0.83 ל-0.78: הקטין פיצול (יותר סיפורים עם 6+ מקורות) בלי לפגוע בדיוק,
// כי ה-LLM משמש שער על כל אזור אפור. מסגור-הפוך קיצוני (~0.74) עדיין דורש עבודה עתידית.
export const SIM_MERGE = 0.9; // מעל → מיזוג אוטומטי
export const SIM_NEW = 0.78; // מתחת → אשכול חדש
// בין השניים (אזור אפור) → LLM מכריע (gemini.sameEvent)

export const TIME_WINDOW_HOURS = 48;

// דמיון קוסינוס בין שני וקטורים.
export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom === 0 ? 0 : dot / denom;
}

// עדכון centroid אינקרמנטלי בעת הוספת כתבה לאשכול.
export function updateCentroid(
  centroid: number[],
  count: number,
  incoming: number[]
): number[] {
  return centroid.map((v, i) => (v * count + incoming[i]) / (count + 1));
}

// TODO (שלב ingestion):
// assignArticleToCluster(article):
//   1. שלוף clusters פעילים בחלון TIME_WINDOW_HOURS (Supabase, pgvector)
//   2. מצא את הדמיון המקסימלי מול centroid
//   3. > SIM_MERGE → מזג | < SIM_NEW → אשכול חדש | אחרת → gemini.sameEvent
//   4. עדכן centroid / counts / last_updated_at / representative_title
