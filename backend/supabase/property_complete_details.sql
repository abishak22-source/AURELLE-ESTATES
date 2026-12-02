-- =====================================================================
-- ABI ESTATES - COMPLETE PROPERTY DETAILS (every home)
-- (backend/supabase/property_complete_details.sql)
--
-- HOW TO USE: Supabase Dashboard > SQL Editor > New query > paste this
-- whole file > Run. Safe to run more than once. Run it AFTER
-- property_floor_plans_units.sql and property_details_upgrade.sql.
-- Nothing is deleted or changed in existing homes: the new fields start empty.
--
-- What it adds to public.properties (all managed in Admin > Properties > Edit):
--   room_details   specifications per room, shown with that room's photos
--                  [{"room": "kitchen", "points": ["Modular kitchen with quartz counter"]}]
--   nearby_places  verified places near THIS home with their distance
--                  [{"type": "schools", "name": "...", "distance": "1.2 km"}]
--   rera_number    the RERA registration number (empty = not shown)
--   approvals      approvals list, e.g. ["CMDA approved", "Bank loan approved: SBI, HDFC"]
--   documents      files to download (brochure, approvals...)
--                  [{"title": "Brochure", "kind": "brochure", "url": "https://..."}]
--   price_details  price breakdown rows [{"label": "Car parking", "value": "Included"}]
--
-- Inside the existing "gallery" list each photo can now also have:
--   "reference": true  (a stock / reference image, NOT a photo of this home -
--                       the website labels it), "credit", "source", "license"
--
-- Storage: the "site-media" bucket also accepts PDF files (brochures, floor
-- plan documents), up to 20 MB. Images stay limited to 8 MB by the backend.
-- =====================================================================

begin;

-- ---------- 1. THE NEW COLUMNS ----------
alter table public.properties
    add column if not exists room_details  jsonb not null default '[]'::jsonb,
    add column if not exists nearby_places jsonb not null default '[]'::jsonb,
    add column if not exists rera_number   text  not null default '',
    add column if not exists approvals     jsonb not null default '[]'::jsonb,
    add column if not exists documents     jsonb not null default '[]'::jsonb,
    add column if not exists price_details jsonb not null default '[]'::jsonb;


-- ---------- 2. EACH LIST COLUMN MUST BE A LIST ----------
do $$
declare
    column_name text;
begin
    foreach column_name in array array['room_details', 'nearby_places', 'approvals', 'documents', 'price_details'] loop
        if not exists (select 1 from pg_constraint where conname = 'properties_' || column_name || '_is_list') then
            execute format('alter table public.properties add constraint %I check (jsonb_typeof(%I) = ''array'')',
                'properties_' || column_name || '_is_list', column_name);
        end if;
    end loop;
end $$;


-- ---------- 3. PDF FILES IN THE MEDIA BUCKET ----------
update storage.buckets
   set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'application/pdf'],
       file_size_limit = 20971520
 where id = 'site-media';

commit;

-- Tell the API about the new columns straight away
notify pgrst, 'reload schema';
