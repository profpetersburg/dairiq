/*
# Remove the weak farm membership update policy

1. Security
- `farm_memberships` had two permissive UPDATE policies. The older one
  (`update_own_memberships`) allowed any farm owner/admin to write a membership row
  while its WITH CHECK only required plain membership, which let a FARM_ADMIN set
  `role = 'FARM_OWNER'` and take over the farm.
- The remaining policy `update_farm_memberships` keeps the same legitimate capability
  (owners and admins manage memberships) while restricting promotion to FARM_OWNER to
  existing owners.

2. Notes
- No data is modified. Only the redundant, weaker policy is removed.
*/

DROP POLICY IF EXISTS "update_own_memberships" ON public.farm_memberships;
