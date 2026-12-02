-- =====================================================================
-- ABI ESTATES - FLOOR PLANS + UNIT AVAILABILITY
-- (backend/supabase/property_floor_plans_units.sql)
--
-- HOW TO USE: Supabase Dashboard > SQL Editor > New query > paste this
-- whole file > Run. Safe to run more than once. Run it AFTER admin_cms.sql
-- (it adds two columns to the "properties" table made there).
-- Nothing is deleted or changed in existing homes: both new lists start empty.
--
-- What it adds to public.properties (same style as "gallery" and
-- "specifications", so no new table or API is needed):
--   floor_plans   floor plan drawings, kept apart from the normal photos
--                 [{"url": "...", "title": "Typical floor - 3 BHK", "alt": "..."}]
--   units         one row per flat / villa / plot in the project
--                 [{"unit": "A-101", "floor": "1", "bhk": 3, "area": "1,450 sq.ft.",
--                   "price": "₹1.2 Cr", "status": "Available"}]
--                 status is one of: Available, Booked, Sold
--
-- The admin panel checks every value before saving; the checks below only
-- make sure each column always holds a list.
-- =====================================================================

begin;

-- ---------- 1. THE TWO NEW COLUMNS ----------
alter table public.properties
    add column if not exists floor_plans jsonb not null default '[]'::jsonb,
    add column if not exists units       jsonb not null default '[]'::jsonb;


-- ---------- 2. EACH COLUMN MUST BE A LIST ----------
do $$
begin
    if not exists (select 1 from pg_constraint where conname = 'properties_floor_plans_is_list') then
        alter table public.properties
            add constraint properties_floor_plans_is_list check (jsonb_typeof(floor_plans) = 'array');
    end if;
    if not exists (select 1 from pg_constraint where conname = 'properties_units_is_list') then
        alter table public.properties
            add constraint properties_units_is_list check (jsonb_typeof(units) = 'array');
    end if;
end $$;

commit;

-- Tell the API about the new columns straight away
notify pgrst, 'reload schema';
