// חישוב התפלגות ההטיה של סיפור — on-the-fly מהמקורות שסיקרו.
// לא נשמר ב-DB (ראה docs/02): תמיד נגזר מ-articles → sources.biasSecurity.

import { Cluster, BiasBucket, biasBucket } from "./types";

export interface BiasDistribution {
  counts: Record<BiasBucket, number>;
  percentages: Record<BiasBucket, number>;
  total: number;
  blindspot: BiasBucket | null; // צד שסיקר מתחת לסף — "כמעט לא סוקר"
}

// מספר המקורות הפעילים בכל צד — "המקורות האפשריים" שיכלו לסקר סיפור.
export type SourcePool = Record<BiasBucket, number>;

// כמה מקורות מהצד היינו מצפים לראות (לפי משקלו במאגר) כדי שהיעדרות מוחלטת
// תיחשב Blindspot. 2 => הסיכוי שצד "פספס" סיפור במקרה הוא ~4%.
// (מאגר נוכחי: 4 שמאל / 12 מרכז / 9 ימין → שמאל מ-13 מקורות, ימין מ-6.)
const BLINDSPOT_MIN_EXPECTED = 2;

export function computeDistribution(cluster: Cluster, pool?: SourcePool): BiasDistribution {
  const counts: Record<BiasBucket, number> = { left: 0, center: 0, right: 0 };

  // מקור ייחודי נספר פעם אחת (לא לפי מספר כתבות)
  const seenSources = new Set<string>();
  for (const article of cluster.articles) {
    if (seenSources.has(article.sourceId)) continue;
    seenSources.add(article.sourceId);
    counts[biasBucket(article.source.biasSecurity)] += 1;
  }

  const total = counts.left + counts.center + counts.right;
  const pct = (n: number) => (total === 0 ? 0 : Math.round((n / total) * 100));
  const percentages: Record<BiasBucket, number> = {
    left: pct(counts.left),
    center: pct(counts.center),
    right: pct(counts.right),
  };

  // Blindspot: רק בין שמאל לימין (מרכז לא רלוונטי ל"עיוורון" של צד).
  // לא לפי אחוזים מהסיקור — צד עם מעט מקורות במאגר תמיד ייראה "חסר" באחוזים.
  // במקום: הצד לא סיקר בכלל, למרות שלפי גודלו במאגר היינו מצפים ל-2+ מקורות ממנו.
  let blindspot: BiasBucket | null = null;
  const poolTotal = pool ? pool.left + pool.center + pool.right : 0;
  if (pool && poolTotal > 0) {
    for (const side of ["left", "right"] as const) {
      const expected = total * (pool[side] / poolTotal);
      if (counts[side] === 0 && expected >= BLINDSPOT_MIN_EXPECTED) blindspot = side;
    }
  }

  return { counts, percentages, total, blindspot };
}

export const bucketLabel: Record<BiasBucket, string> = {
  left: "שמאל",
  center: "מרכז",
  right: "ימין",
};
