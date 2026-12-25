-- A suspended member is out of the chapter until someone lifts the suspension.
--
-- The app sends them away, but the checks the access rules are built on
-- (is_org_member, is_org_officer, org_role_in and others) only left out removed
-- and invited people. So a suspended officer could still read and change
-- records through the database, and through any route that relies on it.
-- They also kept getting officer alerts and chapter announcements.
--
-- They keep a way to see and appeal what was decided about them:
-- my_standards_decisions and file_standards_appeal (225) still work, and two
-- functions here name the chapters they are suspended from and list what they
-- were asked to do. Nothing is deleted; lifting the suspension restores all of
-- it. Safe to run twice.

-- The same words change in every function, so each one is rewritten from its
-- current definition. That way nothing else in them can change by accident.
DO $$
DECLARE
  v_name text;
  v_fn regprocedure;
  v_old text;
  v_new text;
BEGIN
  FOREACH v_name IN ARRAY ARRAY[
    -- who the caller is
    'is_org_member(uuid)', 'org_role(uuid)', 'org_role_in(uuid,text[])', 'is_org_officer(uuid)', 'is_org_admin(uuid)',
    'is_org_owner(uuid)', 'is_org_president_or_owner(uuid)', 'is_org_finance_officer(uuid)', 'is_org_budget_editor(uuid)',
    'can_view_org_payments(uuid)', 'my_member_profile(uuid)', 'trg_event_rsvps_not_draft()',
    -- who is told, asked or counted
    'can_add_chat_room_member(uuid,uuid,uuid)', 'notify_org_officers(uuid,text,text,text,text)', 'trg_notify_announcement()',
    'trg_notify_photo_pending()', 'risk_approvals_needed(uuid)', 'sync_position_tasks(uuid,uuid)', 'join_org_by_link(text)',
    'request_account_action(text,text)',
    -- a suspended owner doesn't count as the owner a chapter must keep, and a
    -- suspended leader's invites and handoffs don't go through
    'protect_org_member_fields()', 'accept_officer_invite(text)', '_run_seat_handoff(uuid)'
  ] LOOP
    v_fn := to_regprocedure('public.' || v_name);
    IF v_fn IS NULL THEN RAISE EXCEPTION 'Function % is missing', v_name; END IF;
    v_old := pg_get_functiondef(v_fn);
    v_new := regexp_replace(v_old, '\(''removed'',\s*''pending_invite''\)', '(''removed'', ''pending_invite'', ''suspended'')', 'g');
    IF v_new <> v_old THEN
      EXECUTE v_new;
    ELSIF v_old !~ '''suspended''' THEN
      RAISE EXCEPTION 'Function % does not check membership the way this change expects', v_name;
    END IF;
  END LOOP;
END $$;

-- Chapters the caller is suspended from. Their own membership row is hidden
-- from them, so the app asks here what to show.
CREATE OR REPLACE FUNCTION public.my_suspended_memberships()
RETURNS TABLE (org_id uuid, org_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT om.org_id, o.name
  FROM public.org_members om JOIN public.organizations o ON o.id = om.org_id
  WHERE om.user_id = (SELECT auth.uid()) AND om.status::text = 'suspended'
  ORDER BY o.name, om.org_id;
$$;

-- What the caller was asked to do. Same columns the member already sees.
CREATE OR REPLACE FUNCTION public.my_standards_obligations(p_org_id uuid)
RETURNS TABLE (id uuid, kind text, description text, amount numeric, hours numeric, due_date date, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT o.id, o.kind, o.description, o.amount, o.hours, o.due_date, o.status
  FROM public.sanction_obligations o
  JOIN public.member_profiles mp ON mp.id = o.member_id AND mp.org_id = o.org_id
  JOIN public.org_members om ON om.org_id = o.org_id AND om.user_id = mp.user_id
    AND om.status::text NOT IN ('removed', 'pending_invite')
  WHERE o.org_id = p_org_id AND mp.user_id = (SELECT auth.uid())
  ORDER BY (o.status <> 'open'), o.due_date NULLS LAST, o.created_at, o.id;
$$;

REVOKE ALL ON FUNCTION public.my_suspended_memberships() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_standards_obligations(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_suspended_memberships() TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_standards_obligations(uuid) TO authenticated;
