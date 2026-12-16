-- Case memory, step 1 of the AI agent plan (Sean, 2026-12-16). Every order keeps what the agent will later
-- learn from: which form bot reading(s) it was made from, and what the salesman answered at Add to Cart.
-- What Production changed is already in review_log (0105). order_cases puts the three side by side.
--
--   form_fill_ids — form_fills (0132) behind the bot-filled Excel(s) imported into the order
--   check_answers — [{ at, answer: fix|keep|engrave, type: ai|kk|extra, kind, source, word, fix, where, count }]
--                   one entry per question the salesman answered (src/utils/checkAnswers.js)
--
-- Both are written with the order itself (insert, or Edit Order while Reviewing Order), so the write guard
-- needs no change.

alter table public.orders
  add column if not exists form_fill_ids uuid[] not null default '{}',
  add column if not exists check_answers jsonb not null default '[]'::jsonb;

-- One row per order: the reading(s), the salesman's answers, the order as submitted / at Done Review / now.
-- security_invoker: only the secret key (bot, agent, SQL editor) sees it; form_fills has no policies.
create or replace view public.order_cases with (security_invoker = true) as
select
  o.id as order_id, o.created_at, o.sekolah, o.sales, o.status, o.parent_order_id,
  o.import_files, o.kertas_kerja_files,
  coalesce((
    select jsonb_agg(jsonb_build_object('id', f.id, 'reading', f.reading, 'kk_path', f.kk_path, 'kk_name', f.kk_name))
    from public.form_fills f where f.id = any(o.form_fill_ids)
  ), '[]'::jsonb) as readings,
  o.check_answers,
  r.original_items as submitted_items,
  r.done_items as reviewed_items,
  r.done_by_name as reviewed_by,
  r.note as review_note,
  o.items as current_items
from public.orders o
left join public.review_log r on r.order_id = o.id;

revoke all on public.order_cases from public, anon, authenticated;
