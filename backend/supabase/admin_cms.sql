-- =====================================================================
-- ABI ESTATES - ADMIN PANEL / CMS DATABASE (backend/supabase/admin_cms.sql)
--
-- HOW TO USE: Supabase Dashboard > SQL Editor > New query > paste this
-- whole file > Run. It is safe to run more than once.
-- Run it AFTER these two files (they create tables this file builds on):
--     1. backend/supabase/chat_database.sql   (chatbot tables + enquiries access)
--     2. backend/supabase/blogs.sql           (blogs table)
--     3. backend/supabase/admin_cms.sql       (this file)
--
-- Nothing here deletes data. Existing tables only get NEW columns.
--
-- Tables (new):
--   admin_users          who may log in to the admin panel, and their role
--   property_categories  property types used by the search (apartment, villa...)
--   properties           every home on the website
--   blog_categories      blog categories (Design, Interiors...)
--   site_settings        website text, contact details, menu, footer, chatbot...
--   faqs                 chatbot questions and answers
--   testimonials         customer reviews on the home page
--   media                images uploaded to Supabase Storage (bucket "site-media")
--   admin_activity_logs  who changed what, and when
-- Tables (updated):
--   blogs                + tags, rich content, SEO fields
--   enquiries            + status, internal notes, follow-up dates
--
-- Security: Row Level Security is ON for every table and there are NO
-- public policies, so the website's public key can never read or write
-- them. Only the backend server (secret key in backend/.env) can, and the
-- backend checks that the person is a logged-in admin first.
-- =====================================================================

create extension if not exists pgcrypto;   -- for gen_random_uuid()

-- ---------- 0. SHARED: keep updated_at correct ----------
create or replace function public.cms_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    new.updated_at = now();
    return new;
end;
$$;
revoke all on function public.cms_set_updated_at() from public, anon, authenticated;


-- ---------- 1. ADMIN USERS ----------
-- One row per person who may use the admin panel. Their password is kept
-- by Supabase Auth (auth.users), never in this table.
--   admin  = everything (also enquiries, chats, users, settings)
--   editor = properties, blogs, media, website content, FAQs, testimonials
create table if not exists public.admin_users (
    user_id        uuid primary key references auth.users(id) on delete cascade,
    email          text not null unique,
    full_name      text not null default '',
    role           text not null default 'editor' check (role in ('admin', 'editor')),
    is_active      boolean not null default true,
    created_at     timestamptz not null default now(),
    updated_at     timestamptz not null default now(),
    last_login_at  timestamptz
);


-- ---------- 2. PROPERTY CATEGORIES ----------
-- The "slug" is what the search forms use (?type=villa), so keep it short.
create table if not exists public.property_categories (
    id           uuid primary key default gen_random_uuid(),
    slug         text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    name         text not null,
    description  text not null default '',
    sort_order   integer not null default 0,
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now()
);

-- The five types the website already uses
insert into public.property_categories (slug, name, sort_order) values
    ('apartment', 'Apartment', 1),
    ('villa', 'Villa', 2),
    ('independent-house', 'Independent house', 3),
    ('plot', 'Plot', 4),
    ('penthouse', 'Penthouse', 5)
on conflict (slug) do nothing;


-- ---------- 3. PROPERTIES ----------
create table if not exists public.properties (
    id               uuid primary key default gen_random_uuid(),
    slug             text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    name             text not null,
    location         text not null default '',      -- shown to visitors, e.g. 'Sholinganallur, OMR'
    area             text not null default '' check (area = '' or area ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),   -- search code, e.g. 'omr'
    category_slug    text not null references public.property_categories(slug) on update cascade,
    type_label       text not null default '',      -- e.g. 'Coastal villa'
    bedrooms         integer not null default 0 check (bedrooms between 0 and 20),
    bathrooms        integer not null default 0 check (bathrooms between 0 and 20),
    size             text not null default '',      -- shown, e.g. '4,200 sq.ft.'
    size_sqft        integer check (size_sqft is null or size_sqft >= 0),
    price            text not null default '',      -- shown, e.g. '₹3.55 Cr'
    price_lakh       numeric(12, 2),                -- for sorting and budget search (100 lakh = 1 crore)
    status           text not null default 'Ready to move'
                     check (status in ('Ready to move', 'Under construction', 'Ready to register', 'Sold out')),
    possession       text not null default '',      -- only for 'Under construction', e.g. 'Dec 2027'
    featured         boolean not null default false,
    tag              text not null default '',      -- small label on the photo
    image            text not null default '',      -- main photo: file name in IMAGES/ or a Storage URL
    image_alt        text not null default '',
    gallery          jsonb not null default '[]'::jsonb,   -- more photos: [{"url": "...", "alt": "..."}]
    description      text not null default '',
    amenities        jsonb not null default '[]'::jsonb,   -- ["Swimming pool", "Covered parking"]
    specifications   jsonb not null default '[]'::jsonb,   -- [{"label": "Facing", "value": "East"}]
    is_published     boolean not null default true,        -- false = draft (hidden from the website)
    sort_order       integer not null default 0,
    seo_title        text not null default '',
    seo_description  text not null default '',
    og_image         text not null default '',
    noindex          boolean not null default false,       -- true = ask search engines not to list it
    created_by       uuid references public.admin_users(user_id) on delete set null,
    updated_by       uuid references public.admin_users(user_id) on delete set null,
    created_at       timestamptz not null default now(),
    updated_at       timestamptz not null default now()
);
create index if not exists properties_published_idx on public.properties (is_published, sort_order);
create index if not exists properties_category_idx on public.properties (category_slug);
create index if not exists properties_area_idx on public.properties (area);


-- ---------- 4. BLOG CATEGORIES ----------
create table if not exists public.blog_categories (
    id          uuid primary key default gen_random_uuid(),
    name        text not null unique,
    sort_order  integer not null default 0,
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now()
);
insert into public.blog_categories (name, sort_order) values
    ('Architecture', 1), ('Neighbourhoods', 2), ('Design', 3), ('At home', 4),
    ('Materials', 5), ('City notes', 6), ('Interiors', 7)
on conflict (name) do nothing;


-- ---------- 5. BLOGS: new columns (table created by blogs.sql) ----------
alter table public.blogs add column if not exists tags            text[] not null default '{}';
alter table public.blogs add column if not exists content         jsonb not null default '[]'::jsonb;  -- rich text blocks: [{"type": "heading", "text": "..."}]
alter table public.blogs add column if not exists seo_title       text not null default '';
alter table public.blogs add column if not exists seo_description text not null default '';
alter table public.blogs add column if not exists og_image        text not null default '';
alter table public.blogs add column if not exists noindex         boolean not null default false;
alter table public.blogs add column if not exists created_by      uuid references public.admin_users(user_id) on delete set null;
alter table public.blogs add column if not exists updated_by      uuid references public.admin_users(user_id) on delete set null;


-- ---------- 6. SITE SETTINGS ----------
-- One row per group, e.g. key 'contact' -> {"email": "...", "phone": "..."}.
-- A missing row means "use the value in JS/site-config.js".
create table if not exists public.site_settings (
    key         text primary key check (key ~ '^[a-z_]+$'),
    value       jsonb not null default '{}'::jsonb,
    updated_by  uuid references public.admin_users(user_id) on delete set null,
    updated_at  timestamptz not null default now()
);


-- ---------- 7. FAQS (chatbot knowledge) ----------
create table if not exists public.faqs (
    id          uuid primary key default gen_random_uuid(),
    faq_key     text not null unique check (faq_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    topic       text not null default 'general',
    questions   text[] not null default '{}',        -- different ways a visitor may ask
    answer      text not null default '',
    action      text not null default '',            -- special answers built from live data (see backend/data/faq.js)
    form        text not null default '' check (form in ('', 'enquiry', 'site_visit')),
    is_active   boolean not null default true,
    sort_order  integer not null default 0,
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now()
);


-- ---------- 8. TESTIMONIALS ----------
-- Only add REAL reviews from real customers, with their permission.
create table if not exists public.testimonials (
    id            uuid primary key default gen_random_uuid(),
    name          text not null,
    place         text not null default '',
    rating        integer not null default 5 check (rating between 1 and 5),
    text          text not null,
    photo         text not null default '',
    is_published  boolean not null default true,
    sort_order    integer not null default 0,
    created_at    timestamptz not null default now(),
    updated_at    timestamptz not null default now()
);


-- ---------- 9. MEDIA (files in Supabase Storage) ----------
create table if not exists public.media (
    id            uuid primary key default gen_random_uuid(),
    storage_path  text not null unique,              -- path inside the bucket, e.g. properties/2026/abc.webp
    url           text not null,                     -- public address of the image
    folder        text not null default 'general' check (folder in ('properties', 'blogs', 'site', 'testimonials', 'general')),
    file_name     text not null default '',
    mime_type     text not null default '',
    size_bytes    integer not null default 0,
    alt_text      text not null default '',
    version       integer not null default 1,        -- goes up when the image is replaced
    uploaded_by   uuid references public.admin_users(user_id) on delete set null,
    created_at    timestamptz not null default now(),
    updated_at    timestamptz not null default now()
);
create index if not exists media_folder_idx on public.media (folder, created_at desc);


-- ---------- 10. ADMIN ACTIVITY LOGS ----------
create table if not exists public.admin_activity_logs (
    id             bigint generated always as identity primary key,
    admin_user_id  uuid references public.admin_users(user_id) on delete set null,
    admin_email    text not null default '',
    action         text not null,                    -- create, update, delete, login, ...
    entity_type    text not null default '',         -- property, blog, enquiry, ...
    entity_id      text not null default '',
    summary        text not null default '',
    details        jsonb not null default '{}'::jsonb,
    created_at     timestamptz not null default now()
);
create index if not exists admin_activity_logs_created_idx on public.admin_activity_logs (created_at desc);


-- ---------- 11. ENQUIRIES: follow-up columns ----------
-- The table already exists (the Contact page saves to it). This only ADDS
-- columns; existing enquiries are kept and start with status 'new'.
do $$
begin
    if to_regclass('public.enquiries') is null then
        create table public.enquiries (
            id                 uuid primary key default gen_random_uuid(),
            full_name          text not null default '',
            email              text not null default '',
            phone              text not null default '',
            property_interest  text not null default '',
            message            text not null default '',
            created_at         timestamptz not null default now()
        );
    end if;

    -- Make sure every enquiry has an id and a date (older tables may lack them)
    if not exists (select 1 from information_schema.columns
                   where table_schema = 'public' and table_name = 'enquiries' and column_name = 'id') then
        execute 'alter table public.enquiries add column id uuid not null default gen_random_uuid() unique';
    end if;
    execute 'alter table public.enquiries add column if not exists created_at timestamptz not null default now()';

    execute 'alter table public.enquiries add column if not exists status text not null default ''new''';
    execute 'alter table public.enquiries add column if not exists notes text not null default ''''';
    execute 'alter table public.enquiries add column if not exists contacted_at timestamptz';
    execute 'alter table public.enquiries add column if not exists updated_at timestamptz not null default now()';

    if not exists (select 1 from pg_constraint where conname = 'enquiries_status_check') then
        execute 'alter table public.enquiries add constraint enquiries_status_check
                 check (status in (''new'', ''contacted'', ''follow_up'', ''converted'', ''closed''))';
    end if;
end;
$$;
create index if not exists enquiries_created_idx on public.enquiries (created_at desc);


-- ---------- 12. updated_at TRIGGERS ----------
do $$
declare
    table_name text;
begin
    foreach table_name in array array['admin_users', 'property_categories', 'properties', 'blog_categories',
                                       'site_settings', 'faqs', 'testimonials', 'media', 'enquiries']
    loop
        execute format('drop trigger if exists %I on public.%I', table_name || '_updated_at', table_name);
        execute format('create trigger %I before update on public.%I for each row execute function public.cms_set_updated_at()',
                       table_name || '_updated_at', table_name);
    end loop;
end;
$$;


-- ---------- 13. ROW LEVEL SECURITY ----------
-- RLS on + no policies = the public (anon) and logged-in website users get
-- nothing. Only the backend's service_role key may read and write.
alter table public.admin_users          enable row level security;
alter table public.property_categories  enable row level security;
alter table public.properties           enable row level security;
alter table public.blog_categories      enable row level security;
alter table public.blogs                enable row level security;
alter table public.site_settings        enable row level security;
alter table public.faqs                 enable row level security;
alter table public.testimonials         enable row level security;
alter table public.media                enable row level security;
alter table public.admin_activity_logs  enable row level security;
alter table public.enquiries            enable row level security;

revoke all on public.admin_users, public.property_categories, public.properties, public.blog_categories,
              public.blogs, public.site_settings, public.faqs, public.testimonials, public.media,
              public.admin_activity_logs, public.enquiries
       from anon, authenticated;

grant select, insert, update, delete on public.admin_users, public.property_categories, public.properties,
              public.blog_categories, public.blogs, public.site_settings, public.faqs, public.testimonials,
              public.media, public.enquiries
       to service_role;
-- Activity logs are a history: the backend may add and read them, never change them
grant select, insert on public.admin_activity_logs to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Chat history is kept forever: the admin panel may read it but never delete it
-- (chat_database.sql gives the backend select/insert/update only - no delete).


-- ---------- 14. STORAGE BUCKET FOR IMAGES ----------
-- "site-media" is PUBLIC for reading (the website shows the images to everyone),
-- but nobody can upload, replace or delete through the public key: there are
-- no storage policies for anon/authenticated. Only the backend (service_role) can.
-- Images only, at most 8 MB each.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site-media', 'site-media', true, 8388608,
        array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'])
on conflict (id) do update
    set public = true,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;


-- Ask the API to see the new tables and columns straight away
notify pgrst, 'reload schema';
