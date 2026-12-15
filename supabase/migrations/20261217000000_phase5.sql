-- Phase 5: clarification lifecycle, vendor replies as new file versions, awards.

alter table clarification_drafts
  add column if not exists generated_by text not null default 'template' check (generated_by in ('llm','template','buyer')),
  add column if not exists guard jsonb,
  add column if not exists approved_at timestamptz,
  add column if not exists sent_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();
create index if not exists clarification_drafts_vendor on clarification_drafts (rfx_id, vendor_id);

-- A file that answers a clarification. Its values supersede earlier files for the same line instead of conflicting.
alter table vendor_files add column if not exists reply_to_draft uuid references clarification_drafts(id) on delete set null;

create table if not exists awards (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,                 -- AWD-26-0142
  rfx_id uuid not null references rfx(id) on delete cascade,
  scenario_id uuid references scenarios(id) on delete set null,
  status text not null default 'approved' check (status in ('approved','withdrawn')),
  overrides jsonb not null default '[]',     -- [{line_no, from, to, reason}]
  snapshot jsonb not null,                   -- the award as approved: allocation, totals, risks
  remarks text,
  approved_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
alter table awards enable row level security;

-- Stubbed outbound email (clarifications, RFx invitations, award letters). Nothing leaves the app.
create table if not exists outbox (
  id uuid primary key default gen_random_uuid(),
  rfx_id uuid references rfx(id) on delete cascade,
  vendor_id uuid references vendors(id) on delete cascade,
  kind text not null check (kind in ('clarification','rfx_invite','award_letter')),
  to_email text,
  subject text not null,
  body text not null,
  status text not null default 'sent_stub',
  created_at timestamptz not null default now()
);
alter table outbox enable row level security;
