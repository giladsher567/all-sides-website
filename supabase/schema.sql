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
