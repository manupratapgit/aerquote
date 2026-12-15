-- Vendor directory: categories (a vendor can cover several), location, GST status, rating, and whether the vendor
-- can be invited (inactive or blacklisted vendors are shown with the reason but cannot be selected).
alter table vendors
  add column if not exists categories text[] not null default '{}',
  add column if not exists state text,
  add column if not exists gstin text,
  add column if not exists gstin_status text check (gstin_status in ('active', 'suspended', 'cancelled', 'not_applicable')),
  add column if not exists rating numeric check (rating between 0 and 5),
  add column if not exists active boolean not null default true,
  add column if not exists blacklisted boolean not null default false,
  add column if not exists status_note text;

-- PO history linked to the vendor record, not only the name on the PO.
alter table baseline_prices add column if not exists vendor_id uuid references vendors(id) on delete set null;
update baseline_prices b set vendor_id = v.id from vendors v where v.name = b.vendor_name and b.vendor_id is null;
create index if not exists baseline_prices_vendor on baseline_prices (vendor_id, po_date desc);
