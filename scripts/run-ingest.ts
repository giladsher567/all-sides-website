// הרצת ה-ingestion מחוץ ל-Next.js — זה מה ש-GitHub Actions מפעיל כל שעה.
// למה לא דרך POST /api/ingest: קריאת HTTP נחתכת ב-timeout של הפלטפורמה
// (60ש' ב-Vercel Hobby), ובנוסף היא מעירה את שרת האתר לחינם. כאן אין תקרה.
//
// הרצה: npm run ingest
// מקומית נטען .env.local; ב-CI המשתנים מגיעים מ-secrets ולכן הקובץ לא קיים.

import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(__dirname, "..", "..");

const envFile = path.join(ROOT, ".env.local");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim(); // env אמיתי גובר
  }
  console.log("נטען .env.local");
}

// בדיקת מפתחות לפני עבודה — כשל מוקדם וברור עדיף על שגיאה עמומה באמצע הריצה
const REQUIRED = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "GEMINI_API_KEY"];
const missing = REQUIRED.filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`חסרים משתני סביבה: ${missing.join(", ")}`);
  process.exit(1);
}

async function main(): Promise<void> {
  // יבוא דינמי — אחרי טעינת ה-env, כדי שגם קריאת env בטעינת מודול תעבוד
  const { runIngestion } = await import("../lib/ingest");

  const started = Date.now();
  const r = await runIngestion();
  const secs = ((Date.now() - started) / 1000).toFixed(1);

  console.log(`\n=== ingestion הסתיים ב-${secs} שניות ===`);
  console.log(`פריטים שנשאבו:    ${r.fetched}`);
  console.log(`כתבות חדשות:      ${r.newArticles}`);
  console.log(`הכרעות LLM:       ${r.grayLLM}`);
  console.log(`אשכולות שהשתנו:   ${r.clustersTouched}`);

  if (r.staleFeeds.length) {
    // לא כישלון — פיד יחיד שקט לא אמור להפיל את הריצה, אבל כדאי לשים לב
    console.warn(`\n⚠  פידים ללא תוכן טרי (${r.staleFeeds.length}): ${r.staleFeeds.join(", ")}`);
  }

  // ניקוי נתונים ישנים. רץ אחרי השאיבה ולא לפניה, כדי שכשל בניקוי
  // לא ימנע את הכנסת החדשות — הוא מדווח ולא מפיל את הריצה.
  const { supabaseAdmin } = await import("../lib/supabase");
  const { data: pruned, error } = await supabaseAdmin().rpc("prune_old_data", {
    centroid_days: 3,
    delete_days: 7,
  });
  if (error) {
    console.warn(`\n⚠  ניקוי נכשל (השאיבה עצמה הצליחה): ${error.message}`);
  } else {
    const p = pruned as { clearedCentroids: number; deletedArticles: number; deletedClusters: number };
    console.log(`\n--- ניקוי ---`);
    console.log(`centroids שאופסו: ${p.clearedCentroids}`);
    console.log(`כתבות שנמחקו:     ${p.deletedArticles}`);
    console.log(`אשכולות שנמחקו:   ${p.deletedClusters}`);
  }

  // ── בדיקת בריאות ──
  // הופכת "כשל שקט" לכשל רועש, כדי שמייל הכישלון של GitHub יתפוס גם אותו.
  //
  // למה davka fetched ולא staleFeeds: פיד RSS מחזיר חלון קבוע (20 הפריטים
  // האחרונים) גם כשאיש לא מפרסם, ולכן המספר מודד *נגישות הפידים* ולא קצב
  // פרסום — והוא לא אמור לזוז בשבת ובחג. staleFeeds, לעומתו, מזייף בדיוק אז.
  //
  // טווח נצפה על פני 10 ריצות: 1,195-1,361. הסף שמרני בכוונה — מתחת למחצית
  // הרצפה הנצפית — כדי שהתראה תמיד תסמן תקלה אמיתית ולא רעש.
  // הבדיקה אחרי הניקוי: קריסת שאיבה לא צריכה לעצור את מדיניות השמירה.
  // ניתן לעקוף דרך env — גם לכיוונון בלי שינוי קוד, וגם כדי לבדוק את מסלול הכשל
  // עצמו (MIN_FETCHED=99999 npm run ingest אמור להיכשל).
  const MIN_FETCHED = Number(process.env.MIN_FETCHED ?? 600);
  if (r.fetched < MIN_FETCHED) {
    console.error(
      `\n✗ בדיקת בריאות נכשלה: נשאבו ${r.fetched} פריטים בלבד (סף: ${MIN_FETCHED}).\n` +
        `  הטווח הרגיל ~1,200-1,400 — סביר שרוב המקורות אינם נגישים.`
    );
    process.exit(1);
  }
}

main().catch((e) => {
  console.error("\ningestion נכשל:", e instanceof Error ? e.stack : e);
  process.exit(1);
});
