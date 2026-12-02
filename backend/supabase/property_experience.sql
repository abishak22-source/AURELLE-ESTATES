-- =====================================================================
-- ABI ESTATES - COMPLETE PROPERTY EXPERIENCE
-- (backend/supabase/property_experience.sql)
--
-- HOW TO USE: Supabase Dashboard > SQL Editor > New query > paste this
-- whole file > Run. Safe to run more than once. Run it LAST, after
-- property_blog_records.sql (see README for the full order).
-- Nothing is deleted or changed in existing homes: new fields start empty.
--
-- What it adds to public.properties:
--   spaces           the home's rooms and areas, each with its own title,
--                    description and specifications (photos point to a
--                    space by its id), e.g.
--                    [{"id": "bedroom-2", "type": "bedrooms", "title": "Bedroom 2",
--                      "description": "...", "specs": ["Attached bathroom", "..."]}]
--   payment_plans    payment plans offered, [{"title": "Construction-linked", "details": "..."}]
--   latitude,        exact map position (optional; the map uses the address
--   longitude        when these are empty)
--   image_reference  true = the MAIN photo is a reference image, not a photo
--                    of this home (the website labels it)
--
-- Inside existing lists (no new columns needed):
--   gallery photos   + "title" (e.g. "Front elevation"), "kind" (photo / render),
--                      "space" (the id of the room it shows)
--   price_details    + "type" (base / additional / registration / maintenance /
--                      other) and "estimate" (true = an estimate, labelled so)
--
-- property_documents: one more category, "structural_drawings".
-- =====================================================================

begin;

-- ---------- 1. NEW COLUMNS ----------
alter table public.properties
    add column if not exists spaces          jsonb   not null default '[]'::jsonb,
    add column if not exists payment_plans   jsonb   not null default '[]'::jsonb,
    add column if not exists latitude        numeric(9, 6),
    add column if not exists longitude       numeric(9, 6),
    add column if not exists image_reference boolean not null default false;


-- ---------- 2. SIMPLE SAFETY CHECKS ----------
do $$
begin
    if not exists (select 1 from pg_constraint where conname = 'properties_spaces_is_list') then
        alter table public.properties add constraint properties_spaces_is_list check (jsonb_typeof(spaces) = 'array');
    end if;
    if not exists (select 1 from pg_constraint where conname = 'properties_payment_plans_is_list') then
        alter table public.properties add constraint properties_payment_plans_is_list check (jsonb_typeof(payment_plans) = 'array');
    end if;
    if not exists (select 1 from pg_constraint where conname = 'properties_coordinates_range') then
        alter table public.properties add constraint properties_coordinates_range check (
            (latitude is null or latitude between -90 and 90) and (longitude is null or longitude between -180 and 180));
    end if;
end $$;


-- ---------- 3. DOCUMENT CATEGORY: structural drawings ----------
-- (only when property_blog_records.sql has created the table)
do $$
begin
    if to_regclass('public.property_documents') is not null then
        alter table public.property_documents drop constraint if exists property_documents_category_check;
        alter table public.property_documents add constraint property_documents_category_check check (category in (
            'overview', 'rera_certificate', 'building_approval', 'land_ownership', 'legal',
            'floor_plans', 'architectural_drawings', 'structural_drawings', 'construction_specs', 'brochure',
            'interior_specs', 'images', 'location', 'certificate', 'other'));
    end if;
end $$;

commit;

-- Tell the API about the new columns straight away
notify pgrst, 'reload schema';
