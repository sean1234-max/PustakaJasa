-- The agent, step 2 batch 1 (Sean, 2026-12-16) — the permit bot's way (Monday's permit_learned): what a person
-- answered once, the bot offers next time instead of asking from scratch.
--
-- bot_learned — a Jenis Plak as the form wrote it → the catalog code someone gave for it (the salesman typing
--               it, or Production answering his "🙋 Ask Production"); a question Production answered.
-- bot_asks    — a question the salesman passed to Production: the form bot's notice in the Production group.
--               Production replies to that notice; the answer goes back to the salesman (orderChat.ts).
-- Only the bot (secret key) reads and writes them.

create table if not exists public.bot_learned (
  id           bigint generated always as identity primary key,
  kind         text not null check (kind in ('plak', 'question')),
  question     text not null,   -- plak: the Jenis Plak as written, upper case, spaces single; question: as asked
  answer       text not null,   -- plak: the code; question: the answer
  sekolah      text,            -- where it came from: that school's answer is offered first
  answered_by  text not null,
  from_production boolean not null default false,
  created_at   timestamptz not null default now()
);
create index if not exists bot_learned_lookup on public.bot_learned (kind, question, id desc);

create table if not exists public.bot_asks (
  id                bigint generated always as identity primary key,
  session_id        uuid not null references public.bot_order_sessions(id) on delete cascade,
  notice_chat_id    bigint not null,
  notice_message_id bigint not null,
  kind              text not null,    -- the order chat's question it is about (pending.kind)
  question          text not null,
  asked_at          timestamptz not null default now(),
  answer            text,
  answered_by       text,
  answered_at       timestamptz,
  unique (notice_chat_id, notice_message_id)
);

alter table public.bot_learned enable row level security;
alter table public.bot_asks enable row level security;
revoke all on public.bot_learned from anon, authenticated;
revoke all on public.bot_asks from anon, authenticated;
