-- Standards cases: who can see them, and when they can be appealed.
--
-- 1. Every officer could read the whole audit log, which names the member in a
--    new case, the member who asked for help with dues, and whoever reported a
--    GreekMatch profile. Those entries now follow the rule of the record they
--    are about. The entries themselves are not changed.
-- 2. A case closes by itself when its last obligation is done, which ended the
--    member's chance to appeal (paying a fine quickly was enough). It can now
--    still be appealed. A case closed by an officer stays final.
-- 3. Someone given standards access through a custom seat could read cases but
--    not work on them. Writing now asks for the permission, not the role.
--
-- Existing cases: a closed case counts as closed by itself when it closed
-- within a minute of its last obligation being done. Safe to run twice.

-- 1. Audit log -------------------------------------------------------------
DROP POLICY IF EXISTS audit_logs_officer_select ON public.audit_logs;
CREATE POLICY audit_logs_officer_select ON public.audit_logs FOR SELECT USING (
  public.is_org_officer(org_id)
  AND CASE resource_type
    WHEN 'standards_cases' THEN public.has_permission(org_id, 'view_standards')
    -- Same roles as the hardship_select policy.
    WHEN 'hardship_requests' THEN public.org_role_in(org_id, ARRAY['owner', 'president', 'treasurer'])
    -- Reports are handled by platform admins, through the server.
    WHEN 'greekmatch_profiles' THEN false
    ELSE true
  END
);

-- 2. Cases that closed by themselves ----------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'standards_cases' AND column_name = 'closed_automatically') THEN
    ALTER TABLE public.standards_cases ADD COLUMN closed_automatically boolean NOT NULL DEFAULT false;
    UPDATE public.standards_cases c
    SET closed_automatically = true
    WHERE c.status = 'closed'
      AND NOT EXISTS (SELECT 1 FROM public.sanction_obligations o WHERE o.case_id = c.id AND o.status = 'open')
      AND abs(extract(epoch FROM c.updated_at
            - (SELECT max(o.completed_at) FROM public.sanction_obligations o WHERE o.case_id = c.id))) < 60;
  END IF;
END $$;
COMMENT ON COLUMN public.standards_cases.closed_automatically IS
  'Closed because its last obligation was done, not by an officer. The member can still appeal.';

CREATE OR REPLACE FUNCTION public.trg_obligations_close_case()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.status <> 'open' AND OLD.status = 'open'
     AND NOT EXISTS (SELECT 1 FROM public.sanction_obligations o WHERE o.case_id = NEW.case_id AND o.status = 'open') THEN
    UPDATE public.standards_cases
    SET status = 'closed', closed_automatically = true, resolved_at = coalesce(resolved_at, now()), updated_at = now()
    WHERE id = NEW.case_id AND status = 'resolved';
  END IF;
  RETURN NEW;
END $$;

-- Any later change of status is someone's decision, so the mark comes off.
CREATE OR REPLACE FUNCTION public.trg_standards_case_status()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND OLD.closed_automatically THEN
    NEW.closed_automatically := false;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS standards_case_status ON public.standards_cases;
CREATE TRIGGER standards_case_status BEFORE UPDATE ON public.standards_cases
  FOR EACH ROW EXECUTE FUNCTION public.trg_standards_case_status();

CREATE OR REPLACE FUNCTION public.my_standards_decisions(p_org_id uuid)
RETURNS TABLE (id uuid, case_type text, status text, sanctions text[], resolved_at timestamptz,
               appeal_notes text, appealed_at timestamptz, can_appeal boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.id, c.case_type, c.status, coalesce(c.sanctions, '{}'), c.resolved_at, c.appeal_notes, c.appealed_at,
         c.appealed_at IS NULL AND (c.status = 'resolved' OR (c.status = 'closed' AND c.closed_automatically))
  FROM public.standards_cases c
  JOIN public.member_profiles mp ON mp.id = c.respondent_id AND mp.org_id = c.org_id
  -- Suspended members too: the suspension may be the decision they appeal.
  JOIN public.org_members om ON om.org_id = c.org_id AND om.user_id = mp.user_id
    AND om.status::text NOT IN ('removed', 'pending_invite')
  WHERE c.org_id = p_org_id
    AND mp.user_id = (SELECT auth.uid())
    -- Undecided cases stay private, unless officers reopened one after an appeal.
    AND (c.status IN ('resolved', 'appealed', 'closed') OR c.appeal_notes IS NOT NULL)
  ORDER BY c.resolved_at DESC NULLS LAST, c.id;
$$;

CREATE OR REPLACE FUNCTION public.file_standards_appeal(p_org_id uuid, p_case_id uuid, p_reason text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_reason text := btrim(coalesce(p_reason, ''));
BEGIN
  IF char_length(v_reason) NOT BETWEEN 1 AND 4000 THEN
    RAISE EXCEPTION 'An appeal needs a reason of up to 4000 characters.' USING ERRCODE = '22023';
  END IF;

  -- One statement, so two appeals sent at once cannot both go through.
  UPDATE public.standards_cases c
  SET status = 'appealed',
      appealed_at = now(),
      -- An appeal of an earlier decision on this case is kept above the new one.
      appeal_notes = concat_ws(E'\n\n', nullif(c.appeal_notes, ''), v_reason),
      updated_at = now()
  WHERE c.id = p_case_id
    AND c.org_id = p_org_id
    AND c.appealed_at IS NULL
    AND (c.status = 'resolved' OR (c.status = 'closed' AND c.closed_automatically))
    AND EXISTS (SELECT 1 FROM public.member_profiles mp
                JOIN public.org_members om ON om.org_id = mp.org_id AND om.user_id = mp.user_id
                  AND om.status::text NOT IN ('removed', 'pending_invite')
                WHERE mp.id = c.respondent_id AND mp.org_id = c.org_id AND mp.user_id = (SELECT auth.uid()));
  IF NOT FOUND THEN RETURN false; END IF;

  INSERT INTO public.audit_logs (org_id, action, resource_type, resource_id)
  VALUES (p_org_id, 'standards_appeal_filed', 'standards_cases', p_case_id::text);
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.my_standards_decisions(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.file_standards_appeal(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_standards_decisions(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.file_standards_appeal(uuid, uuid, text) TO authenticated;

-- 3. Seats with the standards permission -------------------------------------
DROP POLICY IF EXISTS standards_cases_insert ON public.standards_cases;
CREATE POLICY standards_cases_insert ON public.standards_cases FOR INSERT
  WITH CHECK (public.has_permission(org_id, 'manage_standards'));

-- Nobody works on a case about themselves.
DROP POLICY IF EXISTS standards_cases_update ON public.standards_cases;
CREATE POLICY standards_cases_update ON public.standards_cases FOR UPDATE
  USING (public.has_permission(org_id, 'manage_standards')
    AND NOT EXISTS (SELECT 1 FROM public.member_profiles mp
                    WHERE mp.id = standards_cases.respondent_id AND mp.user_id = (SELECT auth.uid())))
  WITH CHECK (public.has_permission(org_id, 'manage_standards'));

DROP POLICY IF EXISTS sanction_obligations_select ON public.sanction_obligations;
CREATE POLICY sanction_obligations_select ON public.sanction_obligations FOR SELECT
  USING (public.has_permission(org_id, 'view_standards')
    OR EXISTS (SELECT 1 FROM public.member_profiles mp
               WHERE mp.id = sanction_obligations.member_id AND mp.user_id = (SELECT auth.uid())));

DROP POLICY IF EXISTS sanction_obligations_insert ON public.sanction_obligations;
CREATE POLICY sanction_obligations_insert ON public.sanction_obligations FOR INSERT
  WITH CHECK (public.has_permission(org_id, 'manage_standards'));

DROP POLICY IF EXISTS sanction_obligations_update ON public.sanction_obligations;
CREATE POLICY sanction_obligations_update ON public.sanction_obligations FOR UPDATE
  USING (public.has_permission(org_id, 'manage_standards')
    AND NOT EXISTS (SELECT 1 FROM public.member_profiles mp
                    WHERE mp.id = sanction_obligations.member_id AND mp.user_id = (SELECT auth.uid())))
  WITH CHECK (public.has_permission(org_id, 'manage_standards'));
