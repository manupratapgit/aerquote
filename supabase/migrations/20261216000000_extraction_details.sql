-- Phase 2: fields the extractor records that the spec's column list did not name.
alter table extracted_items
  add column scope text not null default 'line' check (scope in ('line','group')),
  add column group_text text,
  add column bundle_components text[] not null default '{}',
  add column against_reference text,
  add column printed_price_before_correction numeric,
  add column condition text;

alter table line_mappings
  add column approved_alternate boolean not null default false,
  add column reason text;

create index on line_mappings (rfx_line_id);
create index on extracted_items (vendor_id);
