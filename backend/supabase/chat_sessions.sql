-- Run this once in Supabase Dashboard > SQL Editor.
-- One row stores one chatbot conversation and its collected lead details.
create table if not exists public.chat_sessions (
    id uuid primary key default gen_random_uuid(),
    session_id text not null unique,
    full_name text not null default '',
    phone text not null default '',
    email text not null default '',
    property_interest text not null default '',
    budget text not null default '',
    location text not null default '',
    chat_history jsonb not null default '[]'::jsonb,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

alter table public.chat_sessions enable row level security;

-- Allow only the private backend role to read and write chat sessions.
grant select, insert, update on table public.chat_sessions to service_role;

-- Intentionally no public/anon policies. The backend uses the private
-- SUPABASE_SERVICE_ROLE_KEY, which must never be sent to the browser.
