-- Award and regret letters: one PDF per invited vendor per award, stored in a private bucket, with the vendor's
-- view and acknowledgement recorded from AerSell.
create table if not exists award_letters (
  id uuid primary key default gen_random_uuid(),
  award_id uuid not null references awards(id) on delete cascade,
  vendor_id uuid not null references vendors(id) on delete cascade,
  kind text not null check (kind in ('award','regret')),
  storage_path text not null,
  sent_at timestamptz,
  viewed_at timestamptz,
  acknowledged_at timestamptz,
  acknowledged_by_name text,
  created_at timestamptz not null default now(),
  unique (award_id, vendor_id)
);
alter table award_letters enable row level security;

alter table outbox add column if not exists attachment_path text;
alter table outbox drop constraint if exists outbox_kind_check;
alter table outbox add constraint outbox_kind_check check (kind in ('clarification','rfx_invite','award_letter','regret_letter'));

insert into storage.buckets (id, name, public) values ('award-letters', 'award-letters', false) on conflict (id) do nothing;
