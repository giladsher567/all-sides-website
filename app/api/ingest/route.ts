import { NextRequest, NextResponse } from "next/server";
import { runIngestion } from "@/lib/ingest";

// endpoint להפעלה ידנית של ה-crawler. השאיבה התקופתית *לא* עוברת כאן אלא
// ב-GitHub Actions (.github/workflows/ingest.yml), שמריץ את אותו runIngestion
// ישירות מול Supabase — בלי תקרת הזמן של הפלטפורמה.
// מוגן בטוקן סודי כי ה-URL גלוי ב-repo פומבי.
//
// 60 = התקרה ב-Vercel Hobby. ריצה מלאה עלולה לחרוג מזה ולהיחתך;
// לשאיבה מלאה השתמש ב-`npm run ingest` או ב-workflow.
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization");
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const result = await runIngestion();
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    console.error("ingest error:", e);
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : String(e) },
      { status: 500 }
    );
  }
}
