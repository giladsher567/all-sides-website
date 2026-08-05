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
- **Vercel** — אירוח · **cron** חיצוני מפעיל את `POST /api/ingest`

## הרצה מקומית

```bash
npm install
cp .env.example .env.local   # ומלא ערכים (Windows: copy)
npm run dev                  # http://localhost:3000
```

כרגע המסך הראשי מציג **נתוני דמה** (`lib/mockData.ts`) כדי לראות את ה-UI. חיבור
ה-DB וה-ingestion האמיתי הם השלב הבא.

## אבטחה (repo פומבי!)

- מפתחות API **רק** ב-env vars — לעולם לא בקוד ולא ב-git.
- `POST /api/ingest` מוגן בטוקן סודי (`CRON_SECRET`).

## מבנה

```
app/            — עמודים ו-API routes (Next.js App Router)
  page.tsx        המסך הראשי (פיד)
  api/ingest/     endpoint ה-crawler התקופתי
components/      — BiasBar, StoryCard
lib/            — types, bias, clustering, supabase, gemini
supabase/       — schema.sql
docs/           — מסמכי תכנון (מתודולוגיה, מודל נתונים, מסכים)
```
