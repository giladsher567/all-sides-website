// בחירת כותרת מייצגת לאשכול.
//
// הכותרת צריכה לתאר את מה שרוב המקורות מדווחים, לא את הכתבה הייחודית של מקור
// אחד (פודקאסט, טור דעה, ניתוח). לכן העיקרון הוא "קונצנזוס": כל כותרת מקבלת
// ציון לפי כמה היא דומה (במילים) לשאר הכותרות באשכול, והגבוהה ביותר נבחרת.
// קרבה למרכז ועדכניות משמשים רק כשוברי שוויון.

export interface HeadlineCandidate {
  title: string;
  bias: number; // ציון הטיה של המקור (-2..2)
  publishedAt: string | null;
}

// תחיליות עבריות (ו/ה/ב/ל/מ/ש/כ) — "וטראמפ" ו"טראמפ" הם אותה מילה.
// ההסרה עקבית לכל הכותרות, כך שגם הסרה "שגויה" (שוחח → וחח) עדיין מתאימה.
const PREFIX = /^[והבלמשכ]/;

function tokens(title: string): Set<string> {
  const out = new Set<string>();
  for (const raw of title.split(/[\s\-–—|:;,.!?()"'״׳“”‘’\[\]]+/)) {
    if (raw.length < 2) continue;
    const t = raw.length >= 4 ? raw.replace(PREFIX, "") : raw;
    out.add(t.toLowerCase());
  }
  return out;
}

// דמיון Dice בין שתי קבוצות מילים: 2|A∩B| / (|A|+|B|)
function dice(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return (2 * inter) / (a.size + b.size);
}

// מקורות מדביקים לכותרת תגית בסוף: "| N12", "| צפו", "| וידאו". זו לא חלק מהידיעה.
// מוסרים רק סיומת קצרה (עד 2 מילים) אחרי "|", כדי לא לחתוך כותרת אמיתית.
function cleanTitle(title: string): string {
  return title.replace(/\s*\|\s*[^|]{1,20}$/, (m) =>
    m.replace(/^\s*\|\s*/, "").trim().split(/\s+/).length <= 2 ? "" : m
  ).trim();
}

export function pickRepresentativeTitle(members: HeadlineCandidate[]): string {
  return cleanTitle(pickRaw(members));
}

function pickRaw(members: HeadlineCandidate[]): string {
  if (members.length === 1) return members[0].title;

  // כותרות זהות (אותה כתבה בכמה פידים) נספרות פעם אחת כדי לא לנפח קונצנזוס
  const unique = new Map<string, HeadlineCandidate>();
  for (const m of members) if (!unique.has(m.title)) unique.set(m.title, m);
  const cands = [...unique.values()];
  if (cands.length === 1) return cands[0].title;

  const toks = cands.map((c) => tokens(c.title));
  const score = cands.map((_, i) => {
    let sum = 0;
    for (let j = 0; j < cands.length; j++) if (j !== i) sum += dice(toks[i], toks[j]);
    return sum / (cands.length - 1);
  });

  const idx = cands.map((_, i) => i);
  idx.sort((a, b) => {
    // הפרש קטן מ-0.02 נחשב שוויון — לא נותנים לרעש להכריע מול שוברי השוויון
    const ds = score[b] - score[a];
    if (Math.abs(ds) >= 0.02) return ds;
    const db = Math.abs(cands[a].bias) - Math.abs(cands[b].bias);
    if (db !== 0) return db;
    return (cands[b].publishedAt || "").localeCompare(cands[a].publishedAt || "");
  });
  return cands[idx[0]].title;
}
