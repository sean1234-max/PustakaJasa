-- The agent, batch 2 (Sean, 2026-12-16 — telegram-bot amend.ts / relay.ts, website Agent Desk):
--   • bot_asks also carries Production's takeover / relayed messages and the amend notices: a reply in the
--     Production group to any of them goes back to that salesman's chat (session_id no longer required)
--   • bot_takeovers: a salesman's chat Production took over (/stop) — the bot passes messages both ways
--   • bot_amend_sessions: "改单 / Tambahan" — the order found, confirmed, the change written, sent; its history
--     is the agent's memory of that conversation (last 20 turns)
--   • bot_requests kinds 'amend' / 'tambahan': the change Production makes on the order page (Done / Dismiss)
--   • bot_pictures: pictures the bot asks the Agent Desk (a Production login on Sean's Mac) to draw — the plaque
--     sample and a school's order list; private bucket bot-pictures
--   • orders.ai_generated_at / ai_generated_note: the AI file made (by the Agent Desk or by hand), so it is
--     generated once

alter table public.bot_asks alter column session_id drop not null;
alter table public.bot_asks add column if not exists chat_id bigint;          -- the salesman's chat
alter table public.bot_asks add column if not exists salesman_name text;

create table if not exists public.bot_takeovers (
  chat_id     bigint primary key,      -- the salesman's chat
  by_name     text not null,
  at          timestamptz not null default now()
);

create table if not exists public.bot_amend_sessions (
  id               uuid primary key default gen_random_uuid(),
  chat_id          bigint not null,
  telegram_user_id bigint not null,
  profile_id       uuid not null references public.profiles(id),
  state            text not null default 'find' check (state in ('find', 'confirm', 'pick', 'what', 'review', 'sent', 'cancelled')),
  order_id         text,
  candidates       text[] not null default '{}',
  files            jsonb not null default '[]',   -- [{ fileId, name }] the salesman sent with it
  change           jsonb,                        -- the change as written (amend.ts AmendChange)
  history          jsonb not null default '[]',  -- [{ role: 'salesman' | 'agent', text }], last 20
  request_id       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists bot_amend_sessions_open on public.bot_amend_sessions (chat_id, telegram_user_id) where state not in ('sent', 'cancelled');

alter table public.bot_requests drop constraint if exists bot_requests_kind_check;
alter table public.bot_requests add constraint bot_requests_kind_check check (kind in ('change', 'compare', 'amend', 'tambahan'));

create table if not exists public.bot_pictures (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('sample', 'orders')),
  payload     jsonb not null,           -- sample: { title, pictures: [{ label, jenisPlak, row }] }; orders: { title, orders }
  status      text not null default 'waiting' check (status in ('waiting', 'done', 'failed')),
  paths       text[] not null default '{}',
  error       text,
  created_at  timestamptz not null default now(),
  done_at     timestamptz
);
create index if not exists bot_pictures_waiting on public.bot_pictures (created_at) where status = 'waiting';

alter table public.bot_takeovers enable row level security;
alter table public.bot_amend_sessions enable row level security;
alter table public.bot_pictures enable row level security;
revoke all on public.bot_takeovers from anon, authenticated;
revoke all on public.bot_amend_sessions from anon, authenticated;
revoke all on public.bot_pictures from anon;

drop policy if exists "production draws bot pictures" on public.bot_pictures;
create policy "production draws bot pictures" on public.bot_pictures for select to authenticated
  using (public.current_status() = 'active' and public.current_role() in ('production', 'admin'));
drop policy if exists "production finishes bot pictures" on public.bot_pictures;
create policy "production finishes bot pictures" on public.bot_pictures for update to authenticated
  using (public.current_status() = 'active' and public.current_role() in ('production', 'admin'))
  with check (public.current_status() = 'active' and public.current_role() in ('production', 'admin'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bot-pictures', 'bot-pictures', false, 10485760, array['image/png'])
on conflict (id) do update set public = false, file_size_limit = 10485760, allowed_mime_types = array['image/png'];
drop policy if exists "bot pictures: add" on storage.objects;
create policy "bot pictures: add" on storage.objects for insert to authenticated
  with check (bucket_id = 'bot-pictures' and public.current_status() = 'active' and public.current_role() in ('production', 'admin'));

alter table public.orders add column if not exists ai_generated_at timestamptz;
alter table public.orders add column if not exists ai_generated_note text;
-- what is already past Typing (or made by hand before this) is not the Desk's: only orders reaching Typing from now
-- a system write (orders_write_guard lets pj.system_write through), this transaction only
select set_config('pj.system_write', '1', true);
update public.orders set ai_generated_at = now(), ai_generated_note = 'before the Agent Desk'
where ai_generated_at is null and status in ('In Production', 'Completed', 'Cancelled');
select set_config('pj.system_write', '', true);
