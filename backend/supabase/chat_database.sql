-- =====================================================================
-- ABI ESTATES - CHATBOT DATABASE (backend/supabase/chat_database.sql)
--
-- HOW TO USE: Supabase Dashboard > SQL Editor > New query > paste this
-- whole file > Run. It is safe to run more than once.
--
-- Tables (each one points to the one above it):
--   customers      one row per person (found again by their phone number)
--   conversations  one row per chat session; a customer can have many
--   chat_messages  every message in a conversation, in order (seq)
--
-- Security: Row Level Security is ON and there are NO public policies,
-- so the website (anon / publishable key) can never read or write these
-- tables. Only the backend server, using the secret server key from
-- backend/.env, can use them.
-- =====================================================================

create extension if not exists pgcrypto;   -- for gen_random_uuid()

-- ---------- 1. CUSTOMERS ----------
create table if not exists public.customers (
    id               uuid primary key default gen_random_uuid(),
    full_name        text not null,
    phone            text not null,                 -- as the customer typed it
    phone_normalized text not null unique,          -- digits only, e.g. 919876543210 (used to find returning customers)
    email            text not null default '',
    created_at       timestamptz not null default now(),
    updated_at       timestamptz not null default now(),
    last_seen_at     timestamptz not null default now()
);

-- ---------- 2. CONVERSATIONS ----------
create table if not exists public.conversations (
    id               uuid primary key default gen_random_uuid(),
    session_id       text not null unique,          -- created by the chatbot in the browser
    customer_id      uuid references public.customers(id) on delete set null,
    customer_name    text not null default '',      -- copy at the time of the chat
    customer_phone   text not null default '',
    budget           text not null default '',
    property_type    text not null default '',
    location         text not null default '',
    page_url         text not null default '',      -- the page where the chat started
    user_agent       text not null default '',
    message_count    integer not null default 0,    -- kept up to date by the trigger below
    started_at       timestamptz not null default now(),
    last_message_at  timestamptz
);

create index if not exists conversations_customer_idx on public.conversations (customer_id);
create index if not exists conversations_last_message_idx on public.conversations (last_message_at desc);

-- ---------- 3. CHAT MESSAGES ----------
create table if not exists public.chat_messages (
    id               bigint generated always as identity primary key,
    conversation_id  uuid not null references public.conversations(id) on delete cascade,
    seq              integer not null,              -- 1, 2, 3 ... order inside the conversation
    role             text not null check (role in ('user', 'assistant')),
    content          text not null,
    source           text not null default '',      -- 'lead' (name/phone questions), 'ai', 'local', 'form'
    metadata         jsonb not null default '{}'::jsonb,   -- e.g. homes shown: {"properties": ["slug-1"]}
    sent_at          timestamptz,                   -- time in the visitor's browser
    created_at       timestamptz not null default now(),   -- time it was saved on the server
    unique (conversation_id, seq)                   -- a message is never saved twice
);

create index if not exists chat_messages_conversation_idx on public.chat_messages (conversation_id, seq);

-- ---------- 4. KEEP COUNTS UP TO DATE ----------
create or replace function public.chat_message_added()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    update public.conversations
       set message_count = message_count + 1,
           last_message_at = greatest(coalesce(last_message_at, new.created_at), new.created_at)
     where id = new.conversation_id;
    return new;
end;
$$;

drop trigger if exists chat_message_added on public.chat_messages;
create trigger chat_message_added
    after insert on public.chat_messages
    for each row execute function public.chat_message_added();

revoke all on function public.chat_message_added() from public, anon, authenticated;

-- ---------- 5. ADMIN VIEW (one row per conversation, newest first) ----------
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
       -- The name given IN this conversation comes first, so an old chat never
       -- shows a name that someone else typed later with the same phone number
       coalesce(nullif(c.customer_name, ''), cu.full_name)   as customer_name,
       coalesce(nullif(c.customer_phone, ''), cu.phone)      as customer_phone
  from public.conversations c
  left join public.customers cu on cu.id = c.customer_id;

-- ---------- 6. SECURITY ----------
alter table public.customers     enable row level security;
alter table public.conversations enable row level security;
alter table public.chat_messages enable row level security;

-- Nobody on the public website may touch these tables
revoke all on public.customers, public.conversations, public.chat_messages, public.admin_conversation_list from anon, authenticated;

-- The backend (secret server key = service_role) may read and write
grant select, insert, update on public.customers, public.conversations to service_role;
grant select, insert on public.chat_messages to service_role;
grant select on public.admin_conversation_list to service_role;
grant usage, select on all sequences in schema public to service_role;

-- ---------- 7. FIX: the existing enquiries table ----------
-- The backend key was refused ("permission denied for table enquiries"),
-- so Contact page enquiries could not be saved. This gives the backend access.
do $$
begin
    if to_regclass('public.enquiries') is not null then
        execute 'grant select, insert on public.enquiries to service_role';
    end if;
end;
$$;

-- Ask the API to see the new tables straight away
notify pgrst, 'reload schema';
