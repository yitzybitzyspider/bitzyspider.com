-- Per-stack commands (#129). Yitzy types a command inside an open stack; the browser files one
-- `actions` row of type 'command' and the command executor (bitzy-hq-agents) answers with a card.
-- A command belongs to a stack, not to a card, so card_id may be null for this type only.
-- There was no type check on actions before this (F-022); existing types are untouched, and the
-- owner already inserts through actions_owner_insert (pending only), so no new policy is needed.

alter table public.actions alter column card_id drop not null;

alter table public.actions add constraint actions_card_unless_command
  check (card_id is not null or type = 'command');

-- The shape the executor relies on, enforced where the browser cannot skip it. coalesce: a missing
-- key makes the test NULL, and a NULL check passes, so it must count as false.
alter table public.actions add constraint actions_command_shape
  check (type <> 'command' or coalesce((
        jsonb_typeof(payload) = 'object'
    and jsonb_typeof(payload -> 'text') = 'string'
    and char_length(btrim(payload ->> 'text')) between 1 and 1000
    and jsonb_typeof(payload -> 'stack') = 'string'
    and char_length(payload ->> 'stack') between 1 and 40
    and jsonb_typeof(coalesce(payload -> 'card_ids', '[]'::jsonb)) = 'array'
    and jsonb_array_length(coalesce(payload -> 'card_ids', '[]'::jsonb)) <= 50
  ), false));

create index actions_command_pending on public.actions (created_at) where type = 'command' and status in ('pending', 'claimed');
