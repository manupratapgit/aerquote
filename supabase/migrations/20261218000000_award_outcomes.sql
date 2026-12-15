-- One row per vendor per award, so the vendor-facing AerSell page can read its own outcome without ever loading
-- the award snapshot (which holds every vendor's allocation and prices).
create or replace view award_outcomes as
select
  a.id as award_id,
  a.rfx_id,
  a.status,
  a.approved_at,
  bv->>'vendor' as vendor,
  (bv->>'lines')::int as lines,
  (bv->>'value')::numeric as value
from awards a
cross join lateral jsonb_array_elements(coalesce(a.snapshot->'award'->'by_vendor', '[]'::jsonb)) as bv;

revoke all on award_outcomes from anon, authenticated;
