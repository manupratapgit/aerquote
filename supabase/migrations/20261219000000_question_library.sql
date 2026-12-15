-- Questionnaire library: standard and category-specific supplier questions a buyer picks from in RFx Studio.
-- Rows are loaded by scripts/seed-library.ts (npm run db:seed-library), keyed by `key`.
create table if not exists question_library (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  text text not null,
  type text not null check (type in ('yes_no','number','text','file')),
  is_gate boolean not null default false,
  gate_rule jsonb,
  categories text[],            -- null: applies to every category
  tags text[] not null default '{}',
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
alter table question_library enable row level security;
