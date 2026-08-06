-- סכמת ה-DB ל-Supabase. הרץ ב-SQL Editor של הפרויקט.
-- ראה docs/02-data-model-and-screens.md.

create extension if not exists vector;

-- === מקורות: מאגר דירוג ההטיה (נטען ידנית פעם אחת) ===
create table if not exists sources (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  url           text not null,
  rss_url       text not null,
  bias_security smallint not null check (bias_security between -2 and 2),
  sector        text not null check (sector in ('secular','dati','haredi','arab')),
  ownership     text default '',
  confidence    text not null check (confidence in ('high','med','low')),
  access        text not null default 'rss' check (access in ('rss','scrape','none','gnews')),
  active        boolean not null default true
);

-- === אשכולות (סיפורים) ===
create table if not exists clusters (
  id                   uuid primary key default gen_random_uuid(),
  representative_title text not null,
  centroid             vector(768),
  topic                text,        -- נושא לניווט (מסווג ע"י LLM); ראה TOPICS ב-lib/gemini.ts
  article_count        int not null default 0,
  source_count         int not null default 0,
  first_seen_at        timestamptz not null default now(),
  last_updated_at      timestamptz not null default now()
);

-- === כתבות ===
create table if not exists articles (
  id           uuid primary key default gen_random_uuid(),
  source_id    uuid not null references sources(id),
  cluster_id   uuid references clusters(id),
  title        text not null,
  url          text not null unique,
  summary      text,
  published_at timestamptz,
  fetched_at   timestamptz not null default now(),
  embedding    vector(768)
);

create index if not exists idx_articles_cluster on articles(cluster_id);
create index if not exists idx_articles_fetched on articles(fetched_at);
create index if not exists idx_clusters_updated on clusters(last_updated_at);

-- הערה: אינדקס ivfflat על centroids הושמט ל-v1 (קנה מידה קטן — חישוב cosine ב-JS
-- על אשכולות חלון-48ש' מספיק). להוסיף בעתיד אם הנפח גדל:
-- create index on clusters using hnsw (centroid vector_cosine_ops);


-- === הרשאות ===
-- האתר קורא בלבד, ולכן הוא משתמש במפתח anon החלש — לא ב-service_role.
-- service_role עוקף RLS לחלוטין ולכן הוא נשאר רק ב-GitHub Actions, שם באמת כותבים.
-- התוצאה: גם אם המפתח שב-Vercel ידלוף, אי אפשר לכתוב או למחוק איתו.
--
-- הנתונים כאן פומביים ממילא (הם מוצגים לכל גולש), ולכן SELECT פתוח הוא לא ויתור.

alter table sources  enable row level security;
alter table clusters enable row level security;
alter table articles enable row level security;

-- הרשאות ברירת המחדל של Supabase כוללות את זה, אבל מפורש עדיף על משתמע
grant select on sources, clusters, articles to anon, authenticated;

drop policy if exists "public read sources"  on sources;
drop policy if exists "public read clusters" on clusters;
drop policy if exists "public read articles" on articles;

create policy "public read sources"  on sources  for select to anon, authenticated using (true);
create policy "public read clusters" on clusters for select to anon, authenticated using (true);
create policy "public read articles" on articles for select to anon, authenticated using (true);

-- שים לב: לא הוגדרו policies ל-insert/update/delete בכוונה.
-- בלי policy, RLS חוסם את הפעולה — ולכן anon לא יכול לשנות כלום.


-- === מדיניות שמירה ===
-- בלי זה ה-DB גדל ב-~17MB ליום ומגיע לתקרת 500MB תוך כחודש.
-- נקראת בסוף כל ריצת ingestion (scripts/run-ingest.ts).
create or replace function prune_old_data(
  centroid_days int default 3,
  delete_days   int default 7
)
returns json
language plpgsql
as $$
declare
  cen_cut timestamptz := now() - make_interval(days => centroid_days);
  del_cut timestamptz := now() - make_interval(days => delete_days);
  cleared_centroids int;
  deleted_articles  int;
  deleted_clusters  int;
begin
  -- 1. centroid נקרא רק בחלון ה-clustering (TIME_WINDOW_HOURS=48).
  --    מעבר לזה הוא נטל מת — 3 ימים הם מרווח ביטחון על ה-48 שעות.
  update clusters set centroid = null
   where centroid is not null and last_updated_at < cen_cut;
  get diagnostics cleared_centroids = row_count;

  -- 2. כתבות ישנות. חייב לרוץ *לפני* מחיקת האשכולות:
  --    articles.cluster_id הוא FK בלי on delete cascade.
  delete from articles where fetched_at < del_cut;
  get diagnostics deleted_articles = row_count;

  -- 3. אשכולות ישנים שכבר לא נותרו להם כתבות
  delete from clusters c
   where c.last_updated_at < del_cut
     and not exists (select 1 from articles a where a.cluster_id = c.id);
  get diagnostics deleted_clusters = row_count;

  return json_build_object(
    'clearedCentroids', cleared_centroids,
    'deletedArticles',  deleted_articles,
    'deletedClusters',  deleted_clusters
  );
end $$;

-- קריטי: הפונקציה מוחקת נתונים. ברירת המחדל של Postgres היא EXECUTE ל-PUBLIC,
-- כלומר בלי ה-revoke הזה מפתח anon הפומבי היה יכול למחוק את כל ה-DB —
-- ולעקוף את כל הגנת ה-RLS שלמעלה.
revoke execute on function prune_old_data(int, int) from public, anon, authenticated;
grant  execute on function prune_old_data(int, int) to service_role;

-- ניקוי חד-פעמי של embeddings שכבר נשמרו (הקוד הפסיק לכתוב אותם).
-- משחרר ~13MB. Postgres לא מחזיר את המקום למערכת ההפעלה מיד — autovacuum
-- ממחזר אותו לשימוש חוזר, כך שהטבלה מפסיקה לגדול. זה מספיק למטרה שלנו.
update articles set embedding = null where embedding is not null;
