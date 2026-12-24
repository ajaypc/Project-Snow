-- Housing writes ask for manage_housing.
--
-- Rooms, room assignments and contacts were written by "any officer"
-- (is_org_officer), so a House Manager seat, which carries manage_housing,
-- was refused, while officers with no housing permission were let through.
-- Migration 105 already added the permission for creating and editing rooms;
-- this replaces the officer rules on all three tables.
--
-- Maintenance requests stay open to every officer, as the app intends, and
-- also open to manage_housing. Who can read rooms, assignments and contacts
-- does not change.
--
-- Safe to run twice.

DO $$
DECLARE
  target record;
BEGIN
  FOR target IN SELECT * FROM (VALUES
    ('housing_rooms', 'public.has_permission(org_id, ''manage_housing'')'),
    ('housing_contacts', 'public.has_permission(org_id, ''manage_housing'')'),
    ('housing_assignments', 'room_id IN (SELECT r.id FROM public.housing_rooms r WHERE public.has_permission(r.org_id, ''manage_housing''))')
  ) AS t(tbl, rule)
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', target.tbl || '_officer_write_insert', target.tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', target.tbl || '_officer_write_update', target.tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', target.tbl || '_officer_write_delete', target.tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', target.tbl || '_seat_insert', target.tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', target.tbl || '_seat_update', target.tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', target.tbl || '_manage_insert', target.tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', target.tbl || '_manage_update', target.tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', target.tbl || '_manage_delete', target.tbl);

    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (%s)',
      target.tbl || '_manage_insert', target.tbl, target.rule);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (%s) WITH CHECK (%s)',
      target.tbl || '_manage_update', target.tbl, target.rule, target.rule);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (%s)',
      target.tbl || '_manage_delete', target.tbl, target.rule);
  END LOOP;
END $$;

DROP POLICY IF EXISTS maintenance_requests_select ON public.maintenance_requests;
CREATE POLICY maintenance_requests_select ON public.maintenance_requests FOR SELECT TO authenticated
  USING (
    public.is_org_officer(org_id)
    OR public.has_permission(org_id, 'manage_housing')
    OR (public.is_org_member(org_id) AND submitted_by = (SELECT auth.uid()))
  );
DROP POLICY IF EXISTS maintenance_requests_update ON public.maintenance_requests;
CREATE POLICY maintenance_requests_update ON public.maintenance_requests FOR UPDATE TO authenticated
  USING (public.is_org_officer(org_id) OR public.has_permission(org_id, 'manage_housing'))
  WITH CHECK (public.is_org_officer(org_id) OR public.has_permission(org_id, 'manage_housing'));
