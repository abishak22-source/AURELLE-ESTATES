-- =====================================================================
-- ABI ESTATES - BLOG DATABASE (backend/supabase/blogs.sql)
--
-- HOW TO USE:
--   1. Supabase Dashboard > SQL Editor > New query > paste this whole
--      file > Run. It is safe to run more than once.
--   2. Copy the articles from JS/blogs-data.js into the table:
--         cd backend
--         npm run seed-blogs
--   3. Restart the backend (node server.js). The website now reads the
--      blogs from this table through GET /api/blogs.
--
-- Table:
--   blogs   one row per blog article
--
-- To hide a blog without deleting it: set is_published to false.
-- To change the order on the Blogs page: change sort_order (1 = first).
--
-- Security: Row Level Security is ON and there are NO public policies,
-- so the website (anon / publishable key) can never read or write this
-- table directly. Only the backend server, using the secret server key
-- from backend/.env, can use it.
-- =====================================================================

create extension if not exists pgcrypto;   -- for gen_random_uuid()

-- ---------- 1. BLOGS ----------
create table if not exists public.blogs (
    id            uuid primary key default gen_random_uuid(),
    slug          text not null unique,               -- web address: PAGES/blog/?slug=...
    title         text not null,
    category      text not null default '',           -- e.g. 'Design'
    read_minutes  integer not null default 5,         -- shown as '05 MIN READ'
    published_on  date not null default current_date,
    author        text not null default 'ABI Estates editorial team',
    image         text not null default '',           -- a file name from the IMAGES folder
    image_alt     text not null default '',           -- describes the photo (for screen readers)
    excerpt       text not null default '',           -- short text on the blog card
    intro         text not null default '',           -- first paragraph of the article
    sections      jsonb not null default '[]'::jsonb, -- [{ "heading": "...", "paragraphs": ["..."], "points": ["..."] }]
    takeaways     jsonb not null default '[]'::jsonb, -- ["...", "..."]
    is_published  boolean not null default true,      -- false = hidden from the website
    sort_order    integer not null default 0,         -- 1 = first on the Blogs page
    created_at    timestamptz not null default now(),
    updated_at    timestamptz not null default now(),

    -- Slugs: small letters, numbers and "-" only (they become web addresses)
    constraint blogs_slug_format check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);

-- Fast list of published blogs in page order
create index if not exists blogs_published_order_idx
    on public.blogs (is_published, sort_order, published_on desc);

-- ---------- 2. KEEP updated_at CORRECT ----------
create or replace function public.blogs_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    new.updated_at = now();
    return new;
end;
$$;

drop trigger if exists blogs_set_updated_at on public.blogs;
create trigger blogs_set_updated_at
    before update on public.blogs
    for each row execute function public.blogs_set_updated_at();

revoke all on function public.blogs_set_updated_at() from public, anon, authenticated;

-- ---------- 3. SECURITY ----------
alter table public.blogs enable row level security;
revoke all on table public.blogs from anon, authenticated;
