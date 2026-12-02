-- =====================================================================
-- ABI ESTATES - KEEP ENQUIRIES AND CHATS APART
-- (backend/supabase/separate_enquiries_chats.sql)
--
-- HOW TO USE: Supabase Dashboard > SQL Editor > New query > paste this
-- whole file > Run. Safe to run more than once.
-- Run it AFTER chat_database.sql, admin_cms.sql and chatbot_upgrade.sql.
--
-- Why: the chatbot used to send its leads to the "enquiries" table, so
-- chat leads showed up on the admin Enquiries page. From now on:
--     enquiries              ONLY the website forms (Contact page, home page)
--     conversations          ONLY chatbot chats (+ status and internal notes)
--     chat_contact_requests  NEW: the chatbot's own contact / site visit form
--
-- What this file does:
--   1. conversations: adds status, internal notes, email, contacted date
--   2. creates chat_contact_requests
--   3. MOVES the old chatbot rows out of "enquiries" into
--      chat_contact_requests. It is one single step (delete + insert
--      together): a row is never copied twice and never lost. Rows that
--      were already moved are not there any more, so running this file
--      again moves nothing.
--   4. the admin list view gets the new columns
--   5. security (only the backend may read or write)
-- Nothing is deleted from the chat history.
-- =====================================================================

begin;

create extension if not exists pgcrypto;

-- ---------- 1. CONVERSATIONS: management columns ----------
-- (The first three also come from chatbot_upgrade.sql; repeated here so
--  this file works even if that one was not run yet.)
alter table public.conversations add column if not exists interested_properties text[] not null default '{}';
alter table public.conversations add column if not exists site_visit_requested boolean not null default false;
alter table public.conversations add column if not exists site_visit_requested_at timestamptz;

alter table public.conversations add column if not exists customer_email text not null default '';
alter table public.conversations add column if not exists status text not null default 'new';     -- follow-up status (admin panel)
alter table public.conversations add column if not exists notes text not null default '';         -- internal notes (only the team sees them)
alter table public.conversations add column if not exists contacted_at timestamptz;                -- first time marked "contacted"
alter table public.conversations add column if not exists updated_at timestamptz not null default now();

do $$
begin
    if not exists (select 1 from pg_constraint where conname = 'conversations_status_check') then
        alter table public.conversations add constraint conversations_status_check
            check (status in ('new', 'contacted', 'follow_up', 'converted', 'closed'));
    end if;
end;
$$;

create index if not exists conversations_status_idx on public.conversations (status, last_message_at desc);


-- ---------- 2. CHAT CONTACT REQUESTS ----------
-- One row each time a visitor sends the contact form INSIDE the chatbot
-- (request_type 'enquiry' or 'site_visit'). Rows moved from the old
-- enquiries table can also be 'lead' (the old "new chat lead" emails).
create table if not exists public.chat_contact_requests (
    id                 uuid primary key default gen_random_uuid(),
    conversation_id    uuid references public.conversations(id) on delete set null,
    session_id         text not null default '',
    request_type       text not null default 'enquiry' check (request_type in ('lead', 'enquiry', 'site_visit')),
    full_name          text not null default '',
    phone              text not null default '',
    email              text not null default '',
    property_interest  text not null default '',
    visit_date         date,                              -- preferred site visit date (if given)
    message            text not null default '',
    notes              text not null default '',          -- internal notes carried over from the old enquiry
    moved_from_enquiry text unique,                       -- id of the old enquiries row (moved rows only)
    created_at         timestamptz not null default now()
);

create index if not exists chat_contact_requests_created_idx on public.chat_contact_requests (created_at desc);
create index if not exists chat_contact_requests_conversation_idx on public.chat_contact_requests (conversation_id);


-- ---------- 3. MOVE OLD CHATBOT ROWS OUT OF "enquiries" ----------
-- A chatbot row is one whose message mentions the "Property Assistant chat"
-- (every message the chatbot ever sent did) or whose interest is "Chat assistant".
-- Each row is linked to its conversation by the session id in the message,
-- or else by the same phone number in a chat started up to 1 day before.
with moved as (
    delete from public.enquiries e
     where coalesce(e.property_interest, '') = 'Chat assistant'
        or coalesce(e.message, '') ilike '%Property Assistant chat%'
    returning e.*
)
insert into public.chat_contact_requests
       (conversation_id, session_id, request_type, full_name, phone, email,
        property_interest, visit_date, message, notes, moved_from_enquiry, created_at)
select linked.id,
       coalesce(substring(m.message from 'session ([A-Za-z0-9-]+)\)'), ''),
       case
           when coalesce(m.message, '') ilike 'SITE VISIT REQUEST%' then 'site_visit'
           when coalesce(m.message, '') ilike '%sent from the%' then 'enquiry'
           else 'lead'
       end,
       coalesce(m.full_name, ''),
       coalesce(m.phone, ''),
       coalesce(m.email, ''),
       case when coalesce(m.property_interest, '') = 'Chat assistant' then '' else coalesce(m.property_interest, '') end,
       (substring(m.message from 'preferred date: ([0-9]{4}-[0-9]{2}-[0-9]{2})'))::date,
       coalesce(m.message, ''),
       coalesce(m.notes, ''),
       m.id::text,
       coalesce(m.created_at, now())
  from moved m
  left join lateral (
       select c.id
         from public.conversations c
        where c.session_id = substring(m.message from 'session ([A-Za-z0-9-]+)\)')
           or (length(regexp_replace(coalesce(m.phone, ''), '[^0-9]', '', 'g')) >= 10
               and right(regexp_replace(c.customer_phone, '[^0-9]', '', 'g'), 10)
                 = right(regexp_replace(m.phone, '[^0-9]', '', 'g'), 10)
               and c.started_at <= m.created_at
               and c.started_at > m.created_at - interval '1 day')
        order by (c.session_id = coalesce(substring(m.message from 'session ([A-Za-z0-9-]+)\)'), '')) desc,
                 c.started_at desc
        limit 1
  ) linked on true;

-- Copy useful details from the moved rows onto their conversations
-- (only fills empty values, never overwrites what is already there)
update public.conversations c
   set customer_email = r.email
  from public.chat_contact_requests r
 where r.conversation_id = c.id
   and c.customer_email = ''
   and r.email <> '';

update public.conversations c
   set site_visit_requested = true,
       site_visit_requested_at = coalesce(c.site_visit_requested_at, r.created_at)
  from public.chat_contact_requests r
 where r.conversation_id = c.id
   and r.request_type = 'site_visit'
   and c.site_visit_requested = false;


-- ---------- 4. ADMIN LIST VIEW (one row per conversation) ----------
-- New columns are added at the END, so the view can be replaced safely.
create or replace view public.admin_conversation_list
with (security_invoker = true) as
select c.id               as conversation_id,
       c.session_id,
       c.started_at,
       c.last_message_at,
       c.message_count,
       c.budget,
       c.property_type,
       c.location,
       c.page_url,
       cu.id              as customer_id,
       coalesce(nullif(c.customer_name, ''), cu.full_name)   as customer_name,
       coalesce(nullif(c.customer_phone, ''), cu.phone)      as customer_phone,
       c.interested_properties,
       c.site_visit_requested,
       c.site_visit_requested_at,
       coalesce(nullif(c.customer_email, ''), cu.email, '')  as customer_email,
       c.status,
       c.notes,
       c.contacted_at,
       c.updated_at,
       (select count(*) from public.chat_contact_requests r where r.conversation_id = c.id)::integer as contact_requests
  from public.conversations c
  left join public.customers cu on cu.id = c.customer_id;


-- ---------- 5. SECURITY ----------
alter table public.chat_contact_requests enable row level security;
revoke all on public.chat_contact_requests from anon, authenticated;
revoke all on public.admin_conversation_list from anon, authenticated;

-- The backend may add and read contact requests (they are chat history: never changed or deleted)
grant select, insert on public.chat_contact_requests to service_role;
-- The backend may change a conversation's status / notes (still no delete: chat history is kept)
grant select, insert, update on public.conversations to service_role;
grant select on public.admin_conversation_list to service_role;
-- The move above deletes chatbot rows from enquiries; the admin panel needs the same rights
grant select, insert, update, delete on public.enquiries to service_role;

commit;

-- Ask the API to see the new columns and table straight away
notify pgrst, 'reload schema';
