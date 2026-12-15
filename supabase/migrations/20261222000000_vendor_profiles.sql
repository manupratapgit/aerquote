-- Vendor profile answers: company-level questionnaire answers a vendor gives once and reuses on every RFQ.
-- A library question is 'company' (true of the company, e.g. GST, ISO 9001) or 'rfq' (depends on this RFQ, e.g. lead time).
alter table question_library add column if not exists scope text not null default 'rfq' check (scope in ('company','rfq'));
update question_library set scope = 'company' where key in ('gst_active','mca_active','nclt_blacklist','iso_9001','msme','esg_policy','authorized_dealer');

create table if not exists vendor_profile_answers (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references vendors(id) on delete cascade,
  library_question_id uuid not null references question_library(id) on delete cascade,
  answer_value jsonb,          -- the form fields: { choice, value, cert_no, cert_date, file_name, brands? }
  answer_text text,
  evidence_path text,          -- storage path in vendor-files of the document, when one was uploaded
  valid_until date,            -- null: no expiry
  source text not null default 'seed',
  updated_at timestamptz not null default now(),
  unique (vendor_id, library_question_id)
);
alter table vendor_profile_answers enable row level security;
