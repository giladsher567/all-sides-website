import { NextRequest, NextResponse } from "next/server";

// endpoint ה-crawler התקופתי. שירות ה-cron (cron-job.org / GitHub Actions)
// קורא לו כל ~30 דק'. מוגן בטוקן סודי כי ה-URL גלוי ב-repo פומבי.
//
// TODO (שלב ingestion):
//   1. שלוף את כל sources.active מ-Supabase
//   2. לכל מקור: משוך RSS, סנן כתבות חדשות (לפי url unique)
//   3. לכל כתבה חדשה: embed(title) ואז assignArticleToCluster()
//   4. עדכן counts / representative_title של האשכולות שנגעו

export async function POST(req: NextRequest) {
  // אימות הטוקן הסודי
  const auth = req.headers.get("authorization");
  const expected = `Bearer ${process.env.CRON_SECRET}`;
  if (!process.env.CRON_SECRET || auth !== expected) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  // TODO: הרצת ה-ingestion. כרגע placeholder.
  return NextResponse.json({
    ok: true,
    message: "ingest endpoint מוכן — לוגיקת השאיבה תיושם בשלב הבא",
    fetched: 0,
    clustered: 0,
  });
}
