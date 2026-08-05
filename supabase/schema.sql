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
  access        text not null default 'rss' check (access in ('rss','scrape','none')),
  active        boolean not null default true
);

-- === אשכולות (סיפורים) ===
create table if not exists clusters (
  id                   uuid primary key default gen_random_uuid(),
  representative_title text not null,
  centroid             vector(768),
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

-- חיפוש דמיון וקטורי (cosine) על centroids
create index if not exists idx_clusters_centroid
  on clusters using ivfflat (centroid vector_cosine_ops) with (lists = 100);
