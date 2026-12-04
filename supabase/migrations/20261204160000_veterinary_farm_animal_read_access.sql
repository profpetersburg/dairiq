-- Allow an approved, accepted veterinarian to read the farm's animal register
-- and legacy health timeline. Clinical tables already use vet_has_farm_access;
-- these two core tables were still governed by the older farm-member-only
-- policies, which prevented a vet from seeing the cow context behind a case.
--
-- Deliberately SELECT-only: vets do not receive direct write access to animal
-- master data or legacy health_events. Clinical changes continue through the
-- audited veterinary workflows and save_vet_consultation RPC.

DROP POLICY IF EXISTS vet_select_appointed_farm_animals ON public.animals;
CREATE POLICY vet_select_appointed_farm_animals
  ON public.animals
  FOR SELECT
  TO authenticated
  USING (public.vet_has_farm_access(farm_id, auth.uid()));

DROP POLICY IF EXISTS vet_select_appointed_farm_health_events ON public.health_events;
CREATE POLICY vet_select_appointed_farm_health_events
  ON public.health_events
  FOR SELECT
  TO authenticated
  USING (public.vet_has_farm_access(farm_id, auth.uid()));
