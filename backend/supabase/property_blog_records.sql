-- =====================================================================
-- ABI ESTATES - PROPERTY-WISE AND BLOG-WISE RECORDS
-- (backend/supabase/property_blog_records.sql)
--
-- HOW TO USE: Supabase Dashboard > SQL Editor > New query > paste this
-- whole file > Run. Safe to run more than once. Run it AFTER admin_cms.sql,
-- blogs.sql and the property_*.sql files (see README for the order).
-- Nothing is deleted. Units and documents already typed into a property
-- (the "units" / "documents" lists) are COPIED into the new tables once.
--
-- Every record belongs to ONE property or ONE blog (foreign key). Deleting a
-- property or blog deletes its own records only - never another one's.
-- A property that has bookings cannot be deleted (sales history is kept).
--
--   property_documents   documentation of each property (RERA certificate,
--                        approvals, land, legal, drawings, brochure...) with
--                        status, expiry, who uploaded it and when
--   property_units       each flat / villa / plot of a property
--   property_bookings    bookings and sales of a unit (a "sale" = a booking
--                        with status 'sold'); customer details, amounts,
--                        payment and registration status
--   property_payments    payments received for a booking
--   property_inventory   VIEW: unit and booking counts per property,
--                        always calculated from the rows above
--   blog_media           gallery / supporting images of each blog
--   blog_documents       supporting documents of each blog
--   blog_properties      the properties a blog refers to
--
-- Automatic (triggers):
--   - a booking sets its unit's status (reserved / booked / sold), and the
--     unit becomes 'available' again when its last booking is cancelled
--   - payments keep the booking's paid total and payment status up to date
--
-- Security: Row Level Security ON, no public policies - only the backend
-- (secret server key) can read or write. Customer details never leave it.
-- =====================================================================

begin;

create extension if not exists pgcrypto;


-- ---------- 1. PROPERTY DOCUMENTS ----------
create table if not exists public.property_documents (
    id           uuid primary key default gen_random_uuid(),
    property_id  uuid not null references public.properties(id) on delete cascade,
    category     text not null default 'other' check (category in (
                     'overview', 'rera_certificate', 'building_approval', 'land_ownership', 'legal',
                     'floor_plans', 'architectural_drawings', 'construction_specs', 'brochure',
                     'interior_specs', 'images', 'location', 'certificate', 'other')),
    name         text not null check (length(name) between 1 and 160),
    file_url     text not null default '',            -- uploaded PDF / image, or a link ('' = not uploaded yet)
    status       text not null default 'pending' check (status in ('available', 'pending', 'missing', 'expired')),
    expires_on   date,                                -- after this date the document counts as expired
    is_public    boolean not null default false,      -- true = downloadable on the website
    notes        text not null default '',
    uploaded_by  uuid references public.admin_users(user_id) on delete set null,
    uploaded_at  timestamptz,                         -- when the current file was added
    updated_by   uuid references public.admin_users(user_id) on delete set null,
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now()
);
create index if not exists property_documents_property_idx on public.property_documents (property_id, category);


-- ---------- 2. PROPERTY UNITS ----------
create table if not exists public.property_units (
    id           uuid primary key default gen_random_uuid(),
    property_id  uuid not null references public.properties(id) on delete cascade,
    unit_number  text not null check (length(unit_number) between 1 and 30),
    floor        text not null default '',
    bhk          integer check (bhk is null or bhk between 0 and 20),
    area         text not null default '',            -- shown, e.g. '1,450 sq.ft.'
    price        text not null default '',            -- shown, e.g. '₹1.2 Cr'
    status       text not null default 'available' check (status in ('available', 'reserved', 'booked', 'sold')),
    notes        text not null default '',
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now(),
    constraint property_units_number_unique unique (property_id, unit_number),
    constraint property_units_id_property unique (id, property_id)     -- lets bookings check the unit's property
);
create index if not exists property_units_property_idx on public.property_units (property_id, status);


-- ---------- 3. BOOKINGS AND SALES ----------
create table if not exists public.property_bookings (
    id                   uuid primary key default gen_random_uuid(),
    -- "restrict": a property with bookings / sales cannot be deleted (unpublish it instead),
    -- so sales history is never lost by accident
    property_id          uuid not null references public.properties(id) on delete restrict,
    unit_id              uuid not null,
    customer_name        text not null check (length(customer_name) between 1 and 120),
    customer_phone       text not null default '',
    customer_email       text not null default '',
    booking_date         date not null default current_date,
    booking_amount       numeric(14, 2) not null default 0 check (booking_amount >= 0),
    sale_price           numeric(14, 2) check (sale_price is null or sale_price >= 0),
    status               text not null default 'booked' check (status in ('reserved', 'booked', 'sold', 'cancelled')),
    paid_total           numeric(14, 2) not null default 0,           -- kept up to date by the payments trigger
    payment_status       text not null default 'pending' check (payment_status in ('pending', 'partial', 'paid', 'refund_due')),
    registration_status  text not null default 'not_started' check (registration_status in ('not_started', 'in_progress', 'registered')),
    notes                text not null default '',
    cancelled_at         timestamptz,
    created_by           uuid references public.admin_users(user_id) on delete set null,
    updated_by           uuid references public.admin_users(user_id) on delete set null,
    created_at           timestamptz not null default now(),
    updated_at           timestamptz not null default now(),
    -- the unit must belong to the SAME property; a unit with bookings cannot be deleted
    constraint property_bookings_unit_fk foreign key (unit_id, property_id)
        references public.property_units (id, property_id) on delete restrict,
    constraint property_bookings_id_property unique (id, property_id)
);
create index if not exists property_bookings_property_idx on public.property_bookings (property_id, status);
-- One active (not cancelled) booking per unit at a time
create unique index if not exists property_bookings_one_active_per_unit
    on public.property_bookings (unit_id) where status <> 'cancelled';


-- ---------- 4. PAYMENTS ----------
create table if not exists public.property_payments (
    id           uuid primary key default gen_random_uuid(),
    booking_id   uuid not null,
    property_id  uuid not null references public.properties(id) on delete cascade,
    amount       numeric(14, 2) not null check (amount > 0),
    paid_on      date not null default current_date,
    method       text not null default 'bank_transfer' check (method in ('bank_transfer', 'upi', 'cheque', 'cash', 'home_loan', 'other')),
    reference    text not null default '',
    notes        text not null default '',
    created_by   uuid references public.admin_users(user_id) on delete set null,
    created_at   timestamptz not null default now(),
    constraint property_payments_booking_fk foreign key (booking_id, property_id)
        references public.property_bookings (id, property_id) on delete cascade
);
create index if not exists property_payments_booking_idx on public.property_payments (booking_id);


-- ---------- 5. BLOG RECORDS ----------
create table if not exists public.blog_media (
    id          uuid primary key default gen_random_uuid(),
    blog_id     uuid not null references public.blogs(id) on delete cascade,
    url         text not null check (length(url) between 1 and 600),
    alt_text    text not null default '',
    caption     text not null default '',
    sort_order  integer not null default 0,
    created_by  uuid references public.admin_users(user_id) on delete set null,
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now()
);
create index if not exists blog_media_blog_idx on public.blog_media (blog_id, sort_order);

create table if not exists public.blog_documents (
    id           uuid primary key default gen_random_uuid(),
    blog_id      uuid not null references public.blogs(id) on delete cascade,
    category     text not null default 'other' check (category in ('source', 'research', 'guide', 'press', 'image_credit', 'other')),
    name         text not null check (length(name) between 1 and 160),
    file_url     text not null default '',
    status       text not null default 'pending' check (status in ('available', 'pending', 'missing', 'expired')),
    expires_on   date,
    is_public    boolean not null default false,
    notes        text not null default '',
    uploaded_by  uuid references public.admin_users(user_id) on delete set null,
    uploaded_at  timestamptz,
    updated_by   uuid references public.admin_users(user_id) on delete set null,
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now()
);
create index if not exists blog_documents_blog_idx on public.blog_documents (blog_id);

create table if not exists public.blog_properties (
    blog_id      uuid not null references public.blogs(id) on delete cascade,
    property_id  uuid not null references public.properties(id) on delete cascade,
    sort_order   integer not null default 0,
    created_at   timestamptz not null default now(),
    primary key (blog_id, property_id)
);
create index if not exists blog_properties_property_idx on public.blog_properties (property_id);


-- ---------- 6. KEEP updated_at CORRECT ----------
-- (public.cms_set_updated_at() comes from admin_cms.sql)
drop trigger if exists property_documents_set_updated_at on public.property_documents;
create trigger property_documents_set_updated_at before update on public.property_documents
    for each row execute function public.cms_set_updated_at();
drop trigger if exists property_units_set_updated_at on public.property_units;
create trigger property_units_set_updated_at before update on public.property_units
    for each row execute function public.cms_set_updated_at();
drop trigger if exists property_bookings_set_updated_at on public.property_bookings;
create trigger property_bookings_set_updated_at before update on public.property_bookings
    for each row execute function public.cms_set_updated_at();
drop trigger if exists blog_media_set_updated_at on public.blog_media;
create trigger blog_media_set_updated_at before update on public.blog_media
    for each row execute function public.cms_set_updated_at();
drop trigger if exists blog_documents_set_updated_at on public.blog_documents;
create trigger blog_documents_set_updated_at before update on public.blog_documents
    for each row execute function public.cms_set_updated_at();


-- ---------- 7. AUTOMATIC STATUS UPDATES ----------
-- 7a. A unit's status follows its active booking (none = available)
create or replace function public.property_unit_sync_status(target_unit uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
    if target_unit is null then
        return;
    end if;
    update public.property_units u
       set status = coalesce((
               select b.status from public.property_bookings b
                where b.unit_id = target_unit and b.status <> 'cancelled'
                order by b.updated_at desc
                limit 1), 'available')
     where u.id = target_unit;
end;
$$;

create or replace function public.property_bookings_after_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if tg_op in ('UPDATE', 'DELETE') then
        perform public.property_unit_sync_status(old.unit_id);
    end if;
    if tg_op in ('INSERT', 'UPDATE') and (tg_op = 'INSERT' or new.unit_id is distinct from old.unit_id or new.status is distinct from old.status) then
        perform public.property_unit_sync_status(new.unit_id);
    end if;
    return null;
end;
$$;

drop trigger if exists property_bookings_sync_unit on public.property_bookings;
create trigger property_bookings_sync_unit after insert or update or delete on public.property_bookings
    for each row execute function public.property_bookings_after_change();

-- 7b. Payment status from the money received:
--     nothing yet = pending, part = partial, all = paid, cancelled with money = refund_due
create or replace function public.property_bookings_payment_status()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
    target numeric;
begin
    target := coalesce(nullif(new.sale_price, 0), nullif(new.booking_amount, 0), 0);
    if new.status = 'cancelled' and new.paid_total > 0 then
        new.payment_status := 'refund_due';
    elsif new.paid_total <= 0 then
        new.payment_status := 'pending';
    elsif target > 0 and new.paid_total >= target then
        new.payment_status := 'paid';
    else
        new.payment_status := 'partial';
    end if;
    if new.status = 'cancelled' and new.cancelled_at is null then
        new.cancelled_at := now();
    elsif new.status <> 'cancelled' then
        new.cancelled_at := null;
    end if;
    return new;
end;
$$;

drop trigger if exists property_bookings_set_payment_status on public.property_bookings;
create trigger property_bookings_set_payment_status before insert or update on public.property_bookings
    for each row execute function public.property_bookings_payment_status();

create or replace function public.property_payments_after_change()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
    target_booking uuid;
begin
    if tg_op = 'DELETE' then
        target_booking := old.booking_id;
    else
        target_booking := new.booking_id;
    end if;
    update public.property_bookings b
       set paid_total = coalesce((select sum(p.amount) from public.property_payments p where p.booking_id = target_booking), 0)
     where b.id = target_booking;
    return null;
end;
$$;

drop trigger if exists property_payments_update_booking on public.property_payments;
create trigger property_payments_update_booking after insert or update or delete on public.property_payments
    for each row execute function public.property_payments_after_change();

revoke all on function public.property_unit_sync_status(uuid) from public, anon, authenticated;
revoke all on function public.property_bookings_after_change() from public, anon, authenticated;
revoke all on function public.property_bookings_payment_status() from public, anon, authenticated;
revoke all on function public.property_payments_after_change() from public, anon, authenticated;


-- ---------- 8. INVENTORY COUNTS PER PROPERTY (always calculated) ----------
create or replace view public.property_inventory
with (security_invoker = true) as
select p.id as property_id,
       coalesce(u.total, 0)       as total_units,
       coalesce(u.available, 0)   as available_units,
       coalesce(u.reserved, 0)    as reserved_units,
       coalesce(u.booked, 0)      as booked_units,
       coalesce(u.sold, 0)        as sold_units,
       coalesce(u.total, 0) - coalesce(u.sold, 0) as remaining_units,
       coalesce(b.cancelled, 0)   as cancelled_bookings,
       coalesce(b.active, 0)      as active_bookings,
       coalesce(b.sales_value, 0) as sales_value,
       coalesce(b.collected, 0)   as amount_collected
  from public.properties p
  left join (
        select property_id,
               count(*) as total,
               count(*) filter (where status = 'available') as available,
               count(*) filter (where status = 'reserved')  as reserved,
               count(*) filter (where status = 'booked')    as booked,
               count(*) filter (where status = 'sold')      as sold
          from public.property_units group by property_id) u on u.property_id = p.id
  left join (
        select property_id,
               count(*) filter (where status = 'cancelled')  as cancelled,
               count(*) filter (where status <> 'cancelled') as active,
               sum(coalesce(sale_price, 0)) filter (where status = 'sold') as sales_value,
               sum(paid_total) filter (where status <> 'cancelled') as collected
          from public.property_bookings group by property_id) b on b.property_id = p.id;


-- ---------- 9. COPY THE UNITS AND DOCUMENTS ALREADY TYPED IN ----------
-- (only if the older list columns exist; each row is copied once)
do $$
begin
    if exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'properties' and column_name = 'units') then
        insert into public.property_units (property_id, unit_number, floor, bhk, area, price, status)
        select p.id,
               left(trim(u ->> 'unit'), 30),
               coalesce(u ->> 'floor', ''),
               case when (u ->> 'bhk') ~ '^[0-9]{1,2}$' and (u ->> 'bhk')::int <= 20 then (u ->> 'bhk')::int end,
               coalesce(u ->> 'area', ''),
               coalesce(u ->> 'price', ''),
               case lower(coalesce(u ->> 'status', '')) when 'booked' then 'booked' when 'sold' then 'sold'
                    when 'reserved' then 'reserved' else 'available' end
          from public.properties p
          cross join lateral jsonb_array_elements(case when jsonb_typeof(p.units) = 'array' then p.units else '[]'::jsonb end) u
         where coalesce(trim(u ->> 'unit'), '') <> ''
        on conflict (property_id, unit_number) do nothing;
    end if;

    if exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'properties' and column_name = 'documents') then
        insert into public.property_documents (property_id, category, name, file_url, status, is_public, uploaded_at)
        select p.id,
               case d ->> 'kind' when 'brochure' then 'brochure' when 'floor_plan' then 'floor_plans'
                    when 'approval' then 'building_approval' else 'other' end,
               left(coalesce(nullif(trim(d ->> 'title'), ''), 'Document'), 160),
               d ->> 'url',
               'available', true, now()
          from public.properties p
          cross join lateral jsonb_array_elements(case when jsonb_typeof(p.documents) = 'array' then p.documents else '[]'::jsonb end) d
         where coalesce(d ->> 'url', '') <> ''
           and not exists (select 1 from public.property_documents x
                            where x.property_id = p.id and x.file_url = d ->> 'url');
    end if;
end $$;


-- ---------- 10. SECURITY ----------
alter table public.property_documents enable row level security;
alter table public.property_units     enable row level security;
alter table public.property_bookings  enable row level security;
alter table public.property_payments  enable row level security;
alter table public.blog_media         enable row level security;
alter table public.blog_documents     enable row level security;
alter table public.blog_properties    enable row level security;

revoke all on public.property_documents, public.property_units, public.property_bookings, public.property_payments,
              public.blog_media, public.blog_documents, public.blog_properties, public.property_inventory
    from anon, authenticated;
grant select, insert, update, delete on public.property_documents, public.property_units, public.property_bookings,
      public.property_payments, public.blog_media, public.blog_documents, public.blog_properties to service_role;
grant select on public.property_inventory to service_role;

commit;

-- Tell the API about the new tables straight away
notify pgrst, 'reload schema';
