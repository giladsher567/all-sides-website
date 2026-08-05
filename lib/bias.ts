// חישוב התפלגות ההטיה של סיפור — on-the-fly מהמקורות שסיקרו.
// לא נשמר ב-DB (ראה docs/02): תמיד נגזר מ-articles → sources.biasSecurity.

import { Cluster, BiasBucket, biasBucket } from "./types";

export interface BiasDistribution {
  counts: Record<BiasBucket, number>;
  percentages: Record<BiasBucket, number>;
  total: number;
  blindspot: BiasBucket | null; // צד שסיקר מתחת לסף — "כמעט לא סוקר"
}

const BLINDSPOT_THRESHOLD = 0.1; // צד עם פחות מ-10% מהסיקור

export function computeDistribution(cluster: Cluster): BiasDistribution {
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

  // Blindspot: רק בין שמאל לימין (מרכז לא רלוונטי ל"עיוורון" של צד)
  let blindspot: BiasBucket | null = null;
  if (total >= 3) {
    for (const side of ["left", "right"] as const) {
      if (counts[side] / total < BLINDSPOT_THRESHOLD) blindspot = side;
    }
  }

  return { counts, percentages, total, blindspot };
}

export const bucketLabel: Record<BiasBucket, string> = {
  left: "שמאל",
  center: "מרכז",
  right: "ימין",
};
