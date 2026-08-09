# כל הצדדים — אגרגטור חדשות ישראלי מכל נקודות המבט

אתר חדשות בסגנון Ground.news לישראל: מציג לכל אירוע איך **שמאל, מרכז וימין** מסקרים
אותו — הכותרת של כל צד זו לצד זו, וקישור לקריאה במקור.

## איך זה עובד (בקצרה)

מתייגים את **המקור** (העיתון) פעם אחת על ציר ימין/שמאל. לכל סיפור, ההתפלגות הפוליטית
נגזרת אוטומטית מ**מי** מהמקורות בחר לסקר אותו. ראה `docs/` לפירוט המלא.

## סטאק

- **Next.js + TypeScript** — אתר full-stack
- **Supabase** (Postgres + pgvector) — DB + חיפוש וקטורי
- **Google Gemini** — embeddings + הכרעת clustering
- **Vercel** — אירוח האתר (הדף הראשי הוא ISR, מתרענן כל 2 דק')
- **GitHub Actions** — מריץ את השאיבה כל 30 דק' ישירות מול Supabase

## הרצה מקומית

```bash
npm install
cp .env.example .env.local   # ומלא ערכים (Windows: copy)
npm run dev                  # http://localhost:3000
```

המסך הראשי קורא **חי מ-Supabase**. אם ה-DB ריק — הפיד יהיה ריק עד השאיבה הראשונה.

## שאיבת חדשות

```bash
npm run ingest    # מקמפל את lib/ ל-Node ומריץ שאיבה מלאה מול Supabase
```

בפרודקשן זה רץ אוטומטית ב-GitHub Actions (`.github/workflows/ingest.yml`) כל 30 דקות.
השאיבה **לא** עוברת דרך האתר: קריאת HTTP הייתה נחתכת בתקרת הזמן של Vercel (60ש')
ומעירה את השרת לחינם. ב-Actions אין תקרה כזו.

`POST /api/ingest` נשאר קיים להפעלה ידנית בלבד, מוגן ב-`CRON_SECRET`.

**להקמה:** ב-repo → Settings → Secrets and variables → Actions, הוסף את
`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`.

⚠️ GitHub משבית workflows מתוזמנים אחרי **60 יום ללא פעילות ב-repo**. אם השאיבה
נעצרת פתאום — זו כנראה הסיבה; יש להפעיל מחדש מטאב Actions.

### בדיקת בריאות

הריצה **נכשלת בכוונה** אם נשאבו פחות מ-600 פריטים, כדי שמייל הכישלון של GitHub
יתפוס גם "כשל שקט" — מצב שבו הריצה ירוקה אבל האתר קפוא בפועל.

הסף מבוסס על טווח נצפה של 1,195-1,361 פריטים לריצה. המספר יציב כי פיד RSS מחזיר
חלון קבוע של פריטים גם כשאיש לא מפרסם — כלומר הוא מודד **נגישות** ולא קצב פרסום,
ולכן לא אמור לצנוח בשבת ובחג. לשנות ב-`MIN_FETCHED` ב-`scripts/run-ingest.ts`.

## אבטחה (repo פומבי!)

- מפתחות API **רק** ב-env vars — לעולם לא בקוד ולא ב-git.
- `POST /api/ingest` מוגן בטוקן סודי (`CRON_SECRET`).
- **הפרדת מפתחות:** האתר קורא עם מפתח `anon` שכפוף ל-RLS (SELECT בלבד).
  `SUPABASE_SERVICE_ROLE_KEY`, שעוקף RLS ויכול למחוק הכל, קיים **רק ב-GitHub
  Actions** ואין להגדיר אותו באירוח האתר. דליפה מצד האירוח לא מאפשרת כתיבה.
- סודות ה-Actions מוצפנים אצל GitHub, אינם חלק ב-repo, ומוסתרים בלוגים.
  ה-workflow מופעל רק ב-`schedule`/`workflow_dispatch` — לא ניתן להפעלה מבחוץ.

## מבנה

```
app/            — עמודים ו-API routes (Next.js App Router)
  page.tsx        המסך הראשי (פיד, ISR)
  api/ingest/     endpoint להפעלה ידנית של ה-crawler
components/      — Feed, BiasBar, StoryCard
lib/            — types, bias, clustering, rss, telegram, supabase, gemini, ingest
scripts/        — run-ingest (השאיבה), seed-sources, audit-sources, test-clustering
.github/        — workflow השאיבה התקופתית
supabase/       — schema.sql
docs/           — מסמכי תכנון (מתודולוגיה, מודל נתונים, מסכים)
```
