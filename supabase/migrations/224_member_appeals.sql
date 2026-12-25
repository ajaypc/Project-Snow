-- Members can see decisions about them and appeal.
--
-- Only standards officers can read or change standards_cases, so the member a
-- case is about could not appeal. The case file stays closed to them. Two
-- functions give them their part of it: the outcome of their own cases
-- (never the description or the officers' notes), and one appeal per decision.
--
-- A resolved case can be appealed; a closed one is final. If officers reopen
-- the case, the next decision can be appealed again (the app clears
-- appealed_at). Safe to run twice.

CREATE OR REPLACE FUNCTION public.my_standards_decisions(p_org_id uuid)
RETURNS TABLE (id uuid, case_type text, status text, sanctions text[], resolved_at timestamptz,
               appeal_notes text, appealed_at timestamptz, can_appeal boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.id, c.case_type, c.status, coalesce(c.sanctions, '{}'), c.resolved_at, c.appeal_notes, c.appealed_at,
         c.status = 'resolved' AND c.appealed_at IS NULL
  FROM public.standards_cases c
  JOIN public.member_profiles mp ON mp.id = c.respondent_id AND mp.org_id = c.org_id
  WHERE c.org_id = p_org_id
    AND mp.user_id = (SELECT auth.uid())
    AND public.is_org_member(p_org_id)
    -- Undecided cases stay private, unless officers reopened one after an appeal.
    AND (c.status IN ('resolved', 'appealed', 'closed') OR c.appeal_notes IS NOT NULL)
  ORDER BY c.resolved_at DESC NULLS LAST, c.id;
$$;

-- True when the appeal was filed; false when there is nothing the caller can
-- appeal (not theirs, not decided, closed, or already appealed).
CREATE OR REPLACE FUNCTION public.file_standards_appeal(p_org_id uuid, p_case_id uuid, p_reason text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_reason text := btrim(coalesce(p_reason, ''));
BEGIN
  IF char_length(v_reason) NOT BETWEEN 1 AND 4000 THEN
    RAISE EXCEPTION 'An appeal needs a reason of up to 4000 characters.' USING ERRCODE = '22023';
  END IF;
  IF NOT public.is_org_member(p_org_id) THEN RETURN false; END IF;

  -- One statement, so two appeals sent at once cannot both go through.
  UPDATE public.standards_cases c
  SET status = 'appealed',
      appealed_at = now(),
      -- An appeal of an earlier decision on this case is kept above the new one.
      appeal_notes = concat_ws(E'\n\n', nullif(c.appeal_notes, ''), v_reason),
      updated_at = now()
  WHERE c.id = p_case_id
    AND c.org_id = p_org_id
    AND c.status = 'resolved'
    AND c.appealed_at IS NULL
    AND EXISTS (SELECT 1 FROM public.member_profiles mp
                WHERE mp.id = c.respondent_id AND mp.org_id = c.org_id AND mp.user_id = (SELECT auth.uid()));
  IF NOT FOUND THEN RETURN false; END IF;

  -- Every officer can read the audit log, so it does not say who appealed.
  INSERT INTO public.audit_logs (org_id, action, resource_type, resource_id)
  VALUES (p_org_id, 'standards_appeal_filed', 'standards_cases', p_case_id::text);
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.my_standards_decisions(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.file_standards_appeal(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_standards_decisions(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.file_standards_appeal(uuid, uuid, text) TO authenticated;
