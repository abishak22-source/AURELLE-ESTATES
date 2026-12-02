-- =====================================================================
-- ABI ESTATES - FULL PROPERTY DETAILS PAGE
-- (backend/supabase/property_details_upgrade.sql)
--
-- HOW TO USE: Supabase Dashboard > SQL Editor > New query > paste this
-- whole file > Run. Safe to run more than once. Run it AFTER admin_cms.sql
-- and property_floor_plans_units.sql.
-- Nothing is deleted or changed in existing homes: the new fields start empty.
--
-- What it adds to public.properties:
--   address         full address, e.g. '12, 3rd Main Road, Adyar, Chennai 600020'
--                   (the map on the property page uses it; empty = the location)
--   balconies       number of balconies (empty = not shown)
--   land_area       land / plot area as shown, e.g. '2,400 sq.ft.' or '1.5 grounds'
--   interior_specs  interior specifications, grouped:
--                   [{"category": "flooring", "points": ["Italian marble in living", "..."]}]
--                   categories: flooring, kitchen, bathrooms, doors, electrical,
--                   wardrobes, ceiling
--
-- No new columns are needed for these (they live inside existing lists):
--   gallery      each photo can have a "category" (exterior, living, bedrooms,
--                bathrooms, kitchen, balcony, pool, other)
--   floor_plans  each plan can have "rooms" [{"name": "Living room", "size": "18 ft x 14 ft"}]
--                and a "document" link (a PDF to download)
-- =====================================================================

begin;

-- ---------- 1. THE NEW COLUMNS ----------
alter table public.properties
    add column if not exists address        text    not null default '',
    add column if not exists balconies      integer,
    add column if not exists land_area      text    not null default '',
    add column if not exists interior_specs jsonb   not null default '[]'::jsonb;


-- ---------- 2. SIMPLE SAFETY CHECKS ----------
do $$
begin
    if not exists (select 1 from pg_constraint where conname = 'properties_balconies_range') then
        alter table public.properties
            add constraint properties_balconies_range check (balconies is null or balconies between 0 and 20);
    end if;
    if not exists (select 1 from pg_constraint where conname = 'properties_interior_specs_is_list') then
        alter table public.properties
            add constraint properties_interior_specs_is_list check (jsonb_typeof(interior_specs) = 'array');
    end if;
end $$;

commit;

-- Tell the API about the new columns straight away
notify pgrst, 'reload schema';
