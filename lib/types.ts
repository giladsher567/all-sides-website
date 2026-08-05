// טיפוסי הליבה של המערכת. תואמים לסכמת ה-DB (supabase/schema.sql).

export type BiasScore = -2 | -1 | 0 | 1 | 2; // הציר הביטחוני-לאומי המוצג
export type BiasBucket = "left" | "center" | "right";
export type Sector = "secular" | "dati" | "haredi" | "arab"; // מאוחסן, לא מוצג ב-v1
export type Confidence = "high" | "med" | "low";

export interface Source {
  id: string;
  name: string;
  url: string;
  rssUrl: string;
  biasSecurity: BiasScore;
  sector: Sector;
  ownership: string;
  confidence: Confidence;
}

export interface Article {
  id: string;
  sourceId: string;
  source: Source; // מצורף בעת קריאה (join)
  title: string;
  url: string;
  summary?: string;
  publishedAt: string; // ISO
}

export interface Cluster {
  id: string;
  representativeTitle: string;
  sourceCount: number;
  lastUpdatedAt: string; // ISO
  topic?: string; // נושא לניווט (מסווג ע"י LLM); ראה TOPICS ב-gemini.ts
  articles: Article[];
}

// שיוך ציון הטיה לדלי שמאל/מרכז/ימין
export function biasBucket(score: BiasScore): BiasBucket {
  if (score < 0) return "left";
  if (score > 0) return "right";
  return "center";
}
