-- AerQuote initial schema. Single-tenant demo: RLS on, no public policies.
-- The app talks to Postgres only server-side with the service role key, which bypasses RLS.
create extension if not exists pgcrypto;

-- ---------- Catalog ----------
create table items (
  id uuid primary key default gen_random_uuid(),
  buyer_item_code text not null unique,
  manufacturer text,
  mpn text,
  mpn_verified boolean not null default false,
  description text not null,
  category text not null,
  specs jsonb not null default '{}',
  uom_base text not null,
  pack_options jsonb not null default '[]',
  approved_alternates jsonb not null default '[]',
  hsn text,
  gst_rate numeric(5,2),
  image_path text,
  image_source text not null default 'generic' check (image_source in ('buyer_catalog','generic','none')),
  source_url text,
  created_at timestamptz not null default now()
);

create table vendors (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  short_code text not null unique,
  contact_email text,
  city text,
  is_incumbent boolean not null default false,
  msme boolean,
  sell_token text unique,
  created_at timestamptz not null default now()
);

create table item_aliases (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references items(id) on delete cascade,
  vendor_id uuid references vendors(id) on delete cascade,
  alias_text text,
  alias_code text,
  created_by text not null default 'system' check (created_by in ('system','buyer')),
  created_at timestamptz not null default now()
);
create index on item_aliases (vendor_id, alias_code);

-- ---------- RFx ----------
create table rfx (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,            -- e.g. RFQ-MRO-26-0142
  title text not null,
  category text,
  buyer_org text,
  plant text,
  currency_base text not null default 'INR',
  status text not null default 'draft',
  terms jsonb not null default '{}',
  due_date date,
  created_at timestamptz not null default now()
);

create table rfx_lines (
  id uuid primary key default gen_random_uuid(),
  rfx_id uuid not null references rfx(id) on delete cascade,
  line_no int not null,
  item_id uuid not null references items(id),
  uom_requested text not null,
  annual_qty numeric not null,
  notes text,
  created_at timestamptz not null default now(),
  unique (rfx_id, line_no)
);

create table questionnaire_questions (
  id uuid primary key default gen_random_uuid(),
  rfx_id uuid not null references rfx(id) on delete cascade,
  q_no int not null,
  text text not null,
  type text not null check (type in ('yes_no','text','number','file')),
  is_gate boolean not null default false,
  gate_rule jsonb,
  applies_to_category text[],
  created_at timestamptz not null default now(),
  unique (rfx_id, q_no)
);

create table baseline_prices (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references items(id) on delete cascade,
  vendor_name text not null,
  unit_price_inr numeric not null,
  uom text not null,
  qty numeric,
  po_date date not null,
  po_number text,
  created_at timestamptz not null default now()
);
create index on baseline_prices (item_id, po_date desc);

-- ---------- Ingestion ----------
create table vendor_files (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references vendors(id) on delete cascade,
  rfx_id uuid not null references rfx(id) on delete cascade,
  storage_path text not null,
  file_name text not null,
  mime text,
  sha256 text not null,
  version int not null default 1,
  received_at timestamptz not null default now(),
  channel text not null check (channel in ('email','whatsapp','upload','aersell')),
  status text not null default 'queued' check (status in ('queued','reading','extracted','needs_review','failed')),
  created_at timestamptz not null default now()
);

create table extraction_runs (
  id uuid primary key default gen_random_uuid(),
  vendor_file_id uuid not null references vendor_files(id) on delete cascade,
  model text not null,
  prompt_version text not null,
  input_tokens int,
  output_tokens int,
  status text not null,
  from_cache boolean not null default false,
  raw_json jsonb,
  error text,
  created_at timestamptz not null default now()
);

-- Survives db:reset so re-runs cost zero tokens.
create table extraction_cache (
  sha256 text not null,
  prompt_version text not null,
  model text not null,
  raw_json jsonb not null,
  created_at timestamptz not null default now(),
  primary key (sha256, prompt_version, model)
);

create table extracted_items (
  id uuid primary key default gen_random_uuid(),
  vendor_file_id uuid not null references vendor_files(id) on delete cascade,
  vendor_id uuid not null references vendors(id) on delete cascade,
  raw_description text,
  raw_item_code text,
  raw_mpn text,
  raw_price numeric,
  raw_currency text,
  raw_uom text,
  raw_pack_size text,
  raw_gst_text text,
  raw_lead_time text,
  offered_brand text,
  is_alternate boolean not null default false,
  source jsonb not null,
  confidence numeric(3,2),
  reason text,
  created_at timestamptz not null default now()
);

create table line_mappings (
  id uuid primary key default gen_random_uuid(),
  extracted_item_id uuid not null references extracted_items(id) on delete cascade,
  rfx_line_id uuid not null references rfx_lines(id) on delete cascade,
  method text not null check (method in ('buyer_code','mpn','alias','fuzzy','llm','buyer')),
  score numeric(4,3),
  status text not null check (status in ('auto','needs_review','confirmed','rejected')),
  created_at timestamptz not null default now()
);

create table vendor_terms (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references vendors(id) on delete cascade,
  rfx_id uuid not null references rfx(id) on delete cascade,
  vendor_file_id uuid references vendor_files(id) on delete cascade,
  term_type text not null check (term_type in ('discount','freight','payment','validity','escalation','gst','moq','lead_time','warranty','duty')),
  value jsonb not null,
  applies_to_line_ids uuid[],
  condition text,
  source jsonb,
  confidence numeric(3,2),
  created_at timestamptz not null default now()
);

-- ---------- Derived ----------
create table normalized_quotes (
  id uuid primary key default gen_random_uuid(),
  rfx_line_id uuid not null references rfx_lines(id) on delete cascade,
  vendor_id uuid not null references vendors(id) on delete cascade,
  unit_price_inr_ex_gst numeric,
  landed_unit_price_inr numeric,
  line_total_inr numeric,
  conversion jsonb not null default '{}',
  status text not null check (status in ('confirmed','converted','inferred','assumed','conflicting','low_confidence','missing','accepted_by_buyer')),
  is_alternate boolean not null default false,
  lead_time_days int,
  source_item_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (rfx_line_id, vendor_id, is_alternate)
);

create table questionnaire_answers (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references vendors(id) on delete cascade,
  question_id uuid not null references questionnaire_questions(id) on delete cascade,
  answer_text text,
  answer_value jsonb,
  evidence_file text,
  source jsonb,
  status text not null check (status in ('answered','partial','unanswered','conflicting')),
  gate_result text not null default 'unknown' check (gate_result in ('pass','fail','unknown')),
  created_at timestamptz not null default now(),
  unique (vendor_id, question_id)
);

create table exceptions (
  id uuid primary key default gen_random_uuid(),
  rfx_id uuid not null references rfx(id) on delete cascade,
  vendor_id uuid references vendors(id) on delete cascade,
  rfx_line_id uuid references rfx_lines(id) on delete cascade,
  type text not null check (type in (
    'missing_line','unit_ambiguous','pack_size_assumed','currency_converted','gst_mismatch','freight_excluded',
    'duty_excluded','conditional_discount','conflicting_values','alternate_offered','alternate_not_approved',
    'price_outlier','low_confidence_read','inferred_from_baseline','list_price_unknown','validity_short',
    'escalation_clause','questionnaire_unanswered')),
  severity text not null check (severity in ('red','amber','info')),
  message text not null,
  suggested_action text,
  status text not null default 'open' check (status in ('open','accepted','edited','sent_to_vendor','resolved','ignored')),
  resolution jsonb,
  created_at timestamptz not null default now()
);
create index on exceptions (rfx_id, status);

create table clarification_drafts (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references vendors(id) on delete cascade,
  rfx_id uuid references rfx(id) on delete cascade,
  exception_ids uuid[] not null default '{}',
  subject text not null,
  body text not null,
  status text not null default 'draft' check (status in ('draft','approved','sent_stub')),
  created_at timestamptz not null default now()
);

create table scenarios (
  id uuid primary key default gen_random_uuid(),
  rfx_id uuid not null references rfx(id) on delete cascade,
  name text not null,
  params jsonb not null,
  result jsonb,
  created_by text not null check (created_by in ('buyer','analyst')),
  created_at timestamptz not null default now()
);

create table chat_messages (
  id uuid primary key default gen_random_uuid(),
  rfx_id uuid references rfx(id) on delete cascade,
  role text not null,
  content jsonb not null,
  tool_calls jsonb,
  tokens int,
  created_at timestamptz not null default now()
);

create table audit_log (
  id uuid primary key default gen_random_uuid(),
  actor text not null check (actor in ('system','buyer','llm','vendor')),
  action text not null,
  entity text not null,
  entity_id uuid,
  before jsonb,
  after jsonb,
  reason text,
  at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index on audit_log (entity, entity_id);

create table llm_usage (
  id uuid primary key default gen_random_uuid(),
  route text not null,
  model text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cache_read_tokens int not null default 0,
  cache_write_tokens int not null default 0,
  at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index on llm_usage (at);

-- ---------- RLS: on everywhere, no policies ----------
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- ---------- Private storage buckets ----------
insert into storage.buckets (id, name, public) values
  ('vendor-files', 'vendor-files', false),
  ('catalog-images', 'catalog-images', false)
on conflict (id) do nothing;
