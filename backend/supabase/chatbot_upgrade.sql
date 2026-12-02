-- =====================================================================
-- ABI ESTATES - AI PROPERTY CONSULTANT (backend/supabase/chatbot_upgrade.sql)
--
-- HOW TO USE: Supabase Dashboard > SQL Editor > New query > paste this
-- whole file > Run. Safe to run more than once. Run it AFTER
-- chat_database.sql and admin_cms.sql (it builds on their tables).
-- Nothing is deleted: existing conversations and messages are kept.
--
-- What it adds:
--   chatbot_unanswered   questions the assistant could not answer from the
--                        website data (the admin panel lists them, so the
--                        team can add an FAQ or a property detail)
--   conversations        + interested_properties  homes the visitor asked about
--                        + site_visit_requested    the visitor asked to visit
--                        + site_visit_requested_at
--
-- Security: Row Level Security ON, no public policies - only the backend
-- (secret server key) can read or write.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- 1. UNANSWERED QUESTIONS ----------
create table if not exists public.chatbot_unanswered (
    id               uuid primary key default gen_random_uuid(),
    question         text not null,
    reply            text not null default '',          -- what the assistant answered
    reason           text not null default 'unknown'
                     check (reason in ('unknown', 'off_topic', 'missing_detail', 'ai_unknown')),
    session_id       text not null default '',
    conversation_id  uuid references public.conversations(id) on delete set null,
    property_slug    text not null default '',          -- the home it was about (if any)
    status           text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
    resolution_note  text not null default '',
    faq_id           uuid references public.faqs(id) on delete set null,   -- the FAQ written to answer it
    resolved_by      uuid references public.admin_users(user_id) on delete set null,
    resolved_at      timestamptz,
    created_at       timestamptz not null default now()
);
create index if not exists chatbot_unanswered_status_idx on public.chatbot_unanswered (status, created_at desc);

-- ---------- 2. CONVERSATIONS: interests + site visits ----------
alter table public.conversations add column if not exists interested_properties text[] not null default '{}';
alter table public.conversations add column if not exists site_visit_requested boolean not null default false;
alter table public.conversations add column if not exists site_visit_requested_at timestamptz;

-- The admin list view gets the new columns (added at the end, so the view can be replaced).
-- Skipped when the view already has them (for example after separate_enquiries_chats.sql,
-- whose view has even more columns - replacing it here would fail).
do $$
begin
    if not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'admin_conversation_list'
                      and column_name = 'interested_properties') then
        execute $view$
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
       c.site_visit_requested_at
  from public.conversations c
  left join public.customers cu on cu.id = c.customer_id
        $view$;
    end if;
end;
$$;

-- ---------- 3. SECURITY ----------
alter table public.chatbot_unanswered enable row level security;
revoke all on public.chatbot_unanswered from anon, authenticated;
grant select, insert, update, delete on public.chatbot_unanswered to service_role;
revoke all on public.admin_conversation_list from anon, authenticated;
grant select on public.admin_conversation_list to service_role;

notify pgrst, 'reload schema';
