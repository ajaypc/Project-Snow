-- Records any member could add, change or delete, because the rule only asked
-- "is this a member?". Each table now asks who the record belongs to, or for the
-- permission its page uses. Safe to run again.

-- True when the signed-in person holds at least one of these permissions.
CREATE OR REPLACE FUNCTION public.has_any_permission(p_org_id uuid, p_permissions text[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.effective_permissions(p_org_id) AS held(permission)
    WHERE held.permission = ANY (p_permissions));
$$;
REVOKE ALL ON FUNCTION public.has_any_permission(uuid, text[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.has_any_permission(uuid, text[]) TO authenticated, service_role;

-- Everyone in the chapter reads these; the named permissions write them.
DO $$
DECLARE r record; p record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('coaching_notes',      ARRAY['edit_roster']),
    ('governance_meetings', ARRAY['manage_governance', 'manage_org_settings']),
    ('sports_game_results', ARRAY['manage_events']),
    ('tournament_brackets', ARRAY['manage_events'])
  ) v(tbl, perms) LOOP
    FOR p IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = r.tbl LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, r.tbl);
    END LOOP;
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.is_org_member(org_id))', r.tbl || '_read', r.tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.has_any_permission(org_id, %L::text[]))', r.tbl || '_add', r.tbl, r.perms);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.has_any_permission(org_id, %L::text[])) WITH CHECK (public.has_any_permission(org_id, %L::text[]))', r.tbl || '_change', r.tbl, r.perms, r.perms);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (public.has_any_permission(org_id, %L::text[]))', r.tbl || '_delete', r.tbl, r.perms);
  END LOOP;
END $$;

-- Handover binders hold budget and vendor notes: officers only.
DROP POLICY IF EXISTS transition_binders_officer ON public.transition_binders;
CREATE POLICY transition_binders_officer ON public.transition_binders FOR ALL TO authenticated
  USING (public.is_org_officer(org_id)) WITH CHECK (public.is_org_officer(org_id));

-- Old versions follow the document: whoever can open it reads them, and
-- whoever manages documents adds them.
DROP POLICY IF EXISTS document_versions_org ON public.document_versions;
DROP POLICY IF EXISTS document_versions_read ON public.document_versions;
CREATE POLICY document_versions_read ON public.document_versions FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND public.is_org_member(d.org_id)));
DROP POLICY IF EXISTS document_versions_manage ON public.document_versions;
CREATE POLICY document_versions_manage ON public.document_versions FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND public.has_permission(d.org_id, 'manage_documents')))
  WITH CHECK (EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND public.has_permission(d.org_id, 'manage_documents')));

-- Club elections ------------------------------------------------------------
-- A vote is private, is cast by its owner, for someone standing in that
-- election, and can be changed until voting closes.
CREATE OR REPLACE FUNCTION public.club_vote_allowed(p_org_id uuid, p_election_id uuid, p_candidate_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_org_member(p_org_id) AND EXISTS (
    SELECT 1 FROM public.club_elections e JOIN public.club_election_candidates c ON c.election_id = e.id
    WHERE e.id = p_election_id AND e.org_id = p_org_id AND c.id = p_candidate_id
      AND e.status = 'open' AND (e.opens_at IS NULL OR e.opens_at <= now()) AND (e.closes_at IS NULL OR e.closes_at > now()));
$$;
REVOKE ALL ON FUNCTION public.club_vote_allowed(uuid, uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.club_vote_allowed(uuid, uuid, uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS club_election_votes_select ON public.club_election_votes;
CREATE POLICY club_election_votes_select ON public.club_election_votes FOR SELECT TO authenticated
  USING (voter_user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS club_election_votes_insert ON public.club_election_votes;
CREATE POLICY club_election_votes_insert ON public.club_election_votes FOR INSERT TO authenticated
  WITH CHECK (voter_user_id = (SELECT auth.uid()) AND public.club_vote_allowed(org_id, election_id, candidate_id));
DROP POLICY IF EXISTS club_election_votes_update ON public.club_election_votes;
CREATE POLICY club_election_votes_update ON public.club_election_votes FOR UPDATE TO authenticated
  USING (voter_user_id = (SELECT auth.uid()))
  WITH CHECK (voter_user_id = (SELECT auth.uid()) AND public.club_vote_allowed(org_id, election_id, candidate_id));

-- Totals without names. While voting is open only the turnout is given
-- (candidate_id is null): a count that moves right after someone votes would
-- show how they voted.
CREATE OR REPLACE FUNCTION public.club_election_totals(p_org_id uuid)
RETURNS TABLE (election_id uuid, candidate_id uuid, votes bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT v.election_id,
    CASE WHEN e.status <> 'open' OR e.closes_at <= now() THEN v.candidate_id END, count(*)
  FROM public.club_election_votes v JOIN public.club_elections e ON e.id = v.election_id
  WHERE e.org_id = p_org_id AND public.is_org_member(p_org_id)
  GROUP BY 1, 2;
$$;
REVOKE ALL ON FUNCTION public.club_election_totals(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.club_election_totals(uuid) TO authenticated, service_role;

-- A member's own records -------------------------------------------------------
DO $$
DECLARE p record;
BEGIN
  FOR p IN SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public'
    AND ((tablename IN ('club_service_hours', 'greek_trip_rsvps', 'interchapter_availability', 'task_comments', 'event_guests') AND permissive = 'PERMISSIVE')
      OR (tablename IN ('form_responses', 'study_hours', 'task_assignees', 'tasks', 'photos', 'photo_requests') AND cmd = 'INSERT')
      OR (tablename IN ('task_assignees', 'study_hours') AND cmd IN ('UPDATE', 'DELETE'))) LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
  END LOOP;
END $$;

-- Service hours: members log their own, unverified.
CREATE POLICY club_service_hours_read ON public.club_service_hours FOR SELECT TO authenticated USING (public.is_org_member(org_id));
CREATE POLICY club_service_hours_add ON public.club_service_hours FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(org_id, 'edit_roster')
    OR (public.is_org_member(org_id) AND public.is_own_member_profile(member_id, org_id) AND verified IS NOT TRUE));
CREATE POLICY club_service_hours_change ON public.club_service_hours FOR UPDATE TO authenticated
  USING (public.has_permission(org_id, 'edit_roster')) WITH CHECK (public.has_permission(org_id, 'edit_roster'));
CREATE POLICY club_service_hours_delete ON public.club_service_hours FOR DELETE TO authenticated USING (public.has_permission(org_id, 'edit_roster'));

-- Study hours: the same, and nobody verifies their own.
CREATE POLICY study_hours_add ON public.study_hours FOR INSERT TO authenticated
  WITH CHECK ((public.has_any_permission(org_id, ARRAY['manage_study_hours', 'edit_roster']) OR (public.is_org_member(org_id) AND public.is_own_member_profile(member_id, org_id)))
    AND (verified_at IS NULL OR (public.has_any_permission(org_id, ARRAY['manage_study_hours', 'edit_roster']) AND NOT public.is_own_member_profile(member_id, org_id))));
CREATE POLICY study_hours_change ON public.study_hours FOR UPDATE TO authenticated
  USING (public.has_any_permission(org_id, ARRAY['manage_study_hours', 'edit_roster']))
  WITH CHECK (public.has_any_permission(org_id, ARRAY['manage_study_hours', 'edit_roster'])
    AND (verified_at IS NULL OR NOT public.is_own_member_profile(member_id, org_id)));
CREATE POLICY study_hours_delete ON public.study_hours FOR DELETE TO authenticated USING (public.has_any_permission(org_id, ARRAY['manage_study_hours', 'edit_roster']));

-- Forms: you answer as yourself, for a form of your own chapter.
CREATE POLICY form_responses_add ON public.form_responses FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.forms f WHERE f.id = form_id
    AND public.is_org_member(f.org_id) AND public.is_own_member_profile(member_id, f.org_id)));

-- Trip answers: your own, or anyone's for trip organizers. The organizers are
-- the same roles as before, plus seats that carry the permission.
CREATE OR REPLACE FUNCTION public.can_manage_org_travel(p_org_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_any_permission(p_org_id, ARRAY['manage_travel', 'edit_roster']);
$$;
CREATE POLICY greek_trip_rsvps_read ON public.greek_trip_rsvps FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.greek_travel_trips t WHERE t.id = trip_id AND public.is_org_member(t.org_id)));
CREATE POLICY greek_trip_rsvps_write ON public.greek_trip_rsvps FOR ALL TO authenticated
  USING (public.can_manage_trip(trip_id) OR EXISTS (SELECT 1 FROM public.greek_travel_trips t
    WHERE t.id = trip_id AND public.is_org_member(t.org_id) AND public.is_own_member_profile(member_id, t.org_id)))
  WITH CHECK (public.can_manage_trip(trip_id) OR EXISTS (SELECT 1 FROM public.greek_travel_trips t
    WHERE t.id = trip_id AND public.is_org_member(t.org_id) AND public.is_own_member_profile(member_id, t.org_id)));

CREATE POLICY interchapter_availability_read ON public.interchapter_availability FOR SELECT TO authenticated USING (public.is_org_member(org_id));
CREATE POLICY interchapter_availability_own ON public.interchapter_availability FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()) AND public.is_org_member(org_id))
  WITH CHECK (user_id = (SELECT auth.uid()) AND public.is_org_member(org_id));

-- Guests' names, phones and emails: the people running the event.
CREATE POLICY event_guests_manage ON public.event_guests FOR ALL TO authenticated
  USING (public.has_any_permission(public.event_org_id(event_id), ARRAY['manage_guest_lists', 'manage_events']))
  WITH CHECK (public.has_any_permission(public.event_org_id(event_id), ARRAY['manage_guest_lists', 'manage_events']));

-- Tasks -----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.can_assign_task(p_task_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = p_task_id AND (public.has_permission(t.org_id, 'manage_tasks')
    OR (t.created_by = (SELECT auth.uid()) AND public.is_org_member(t.org_id))));
$$;
REVOKE ALL ON FUNCTION public.can_assign_task(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_assign_task(uuid) TO authenticated, service_role;

CREATE POLICY tasks_add ON public.tasks FOR INSERT TO authenticated
  WITH CHECK (public.is_org_member(org_id) AND created_by = (SELECT auth.uid()));
CREATE POLICY task_assignees_add ON public.task_assignees FOR INSERT TO authenticated WITH CHECK (public.can_assign_task(task_id));
CREATE POLICY task_assignees_change ON public.task_assignees FOR UPDATE TO authenticated USING (public.can_assign_task(task_id)) WITH CHECK (public.can_assign_task(task_id));
CREATE POLICY task_assignees_delete ON public.task_assignees FOR DELETE TO authenticated USING (public.can_assign_task(task_id));

-- Someone assigned to a task keeps their access only while they are a member,
-- and can't move the task elsewhere or hand it to someone else.
DROP POLICY IF EXISTS tasks_update_merged ON public.tasks;
DROP POLICY IF EXISTS tasks_change ON public.tasks;
CREATE POLICY tasks_change ON public.tasks FOR UPDATE TO authenticated
  USING (public.is_org_member(org_id) AND (public.has_permission(org_id, 'manage_tasks') OR assigned_to = (SELECT auth.uid()) OR created_by = (SELECT auth.uid())
    OR EXISTS (SELECT 1 FROM public.task_assignees ta WHERE ta.task_id = tasks.id AND ta.user_id = (SELECT auth.uid()))))
  WITH CHECK (public.is_org_member(org_id));

CREATE OR REPLACE FUNCTION public.trg_tasks_guard_owner_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Server jobs, and changes made by other triggers (someone leaves, a seat
  -- changes hands), are not a person reassigning the task.
  IF (SELECT auth.uid()) IS NULL OR pg_trigger_depth() > 1 THEN RETURN NEW; END IF;
  IF (NEW.org_id, NEW.created_by) IS DISTINCT FROM (OLD.org_id, OLD.created_by) THEN
    RAISE EXCEPTION 'A task keeps its chapter and its creator.' USING ERRCODE = '42501';
  END IF;
  IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to AND NOT public.can_assign_task(OLD.id) THEN
    RAISE EXCEPTION 'Only the person who created this task, or someone who manages tasks, can reassign it.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_tasks_guard_owner_fields ON public.tasks;
CREATE TRIGGER trg_tasks_guard_owner_fields BEFORE UPDATE OF org_id, created_by, assigned_to ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.trg_tasks_guard_owner_fields();

CREATE POLICY task_comments_read ON public.task_comments FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_id AND public.is_org_member(t.org_id)));
CREATE POLICY task_comments_add ON public.task_comments FOR INSERT TO authenticated
  WITH CHECK (author_id = (SELECT auth.uid()) AND EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_id AND public.is_org_member(t.org_id)));
CREATE POLICY task_comments_change ON public.task_comments FOR UPDATE TO authenticated
  USING (author_id = (SELECT auth.uid()))
  WITH CHECK (author_id = (SELECT auth.uid()) AND EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_id AND public.is_org_member(t.org_id)));
CREATE POLICY task_comments_delete ON public.task_comments FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_id AND public.is_org_member(t.org_id)
    AND (author_id = (SELECT auth.uid()) OR public.has_permission(t.org_id, 'manage_tasks'))));

-- Photos ----------------------------------------------------------------------
-- The chapter's photo settings decide who may upload and whether a photo waits
-- for approval. Until now only the app followed them.
CREATE OR REPLACE FUNCTION public.can_add_photo(p_org_id uuid, p_album_id uuid, p_approved boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_any_permission(p_org_id, ARRAY['approve_photos', 'manage_events', 'manage_social'])
    OR (public.is_org_member(p_org_id)
      AND coalesce(o.settings #>> '{photo_permissions,who_can_upload}', 'all_members') = 'all_members'
      AND (NOT p_approved OR (coalesce(o.settings #>> '{photo_permissions,require_approval}', 'true') = 'false'
        AND NOT EXISTS (SELECT 1 FROM public.photo_albums a WHERE a.id = p_album_id AND a.require_upload_approval))))
  FROM public.organizations o WHERE o.id = p_org_id;
$$;
REVOKE ALL ON FUNCTION public.can_add_photo(uuid, uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_add_photo(uuid, uuid, boolean) TO authenticated, service_role;
CREATE POLICY photos_add ON public.photos FOR INSERT TO authenticated
  WITH CHECK (uploaded_by = (SELECT auth.uid()) AND public.can_add_photo(org_id, album_id, status IS DISTINCT FROM 'pending'));
CREATE POLICY photo_requests_add ON public.photo_requests FOR INSERT TO authenticated
  WITH CHECK (public.is_org_member(org_id) AND requested_by = (SELECT auth.uid()));

-- Between chapters --------------------------------------------------------------
-- A workspace belongs to the two chapters of an accepted proposal.
CREATE OR REPLACE FUNCTION public.can_run_workspace(p_proposal_id uuid, p_org_ids uuid[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.interchapter_proposals p
    WHERE p.id = p_proposal_id AND p.status = 'accepted' AND cardinality(p_org_ids) = 2
      AND p_org_ids @> ARRAY[p.proposing_org_id, p.target_org_id]
      AND (public.has_any_permission(p.proposing_org_id, ARRAY['manage_interchapter', 'manage_events'])
        OR public.has_any_permission(p.target_org_id, ARRAY['manage_interchapter', 'manage_events'])));
$$;
REVOKE ALL ON FUNCTION public.can_run_workspace(uuid, uuid[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_run_workspace(uuid, uuid[]) TO authenticated, service_role;
DROP POLICY IF EXISTS interchapter_workspaces_member ON public.interchapter_workspaces;
DROP POLICY IF EXISTS interchapter_workspaces_read ON public.interchapter_workspaces;
CREATE POLICY interchapter_workspaces_read ON public.interchapter_workspaces FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM unnest(org_ids) o(id) WHERE public.is_org_member(o.id)));
DROP POLICY IF EXISTS interchapter_workspaces_write ON public.interchapter_workspaces;
CREATE POLICY interchapter_workspaces_write ON public.interchapter_workspaces FOR ALL TO authenticated
  USING (public.can_run_workspace(proposal_id, org_ids)) WITH CHECK (public.can_run_workspace(proposal_id, org_ids));

-- The other chapter could never read a message sent to it.
DROP POLICY IF EXISTS messages_select ON public.messages;
CREATE POLICY messages_select ON public.messages FOR SELECT TO authenticated
  USING (public.is_org_member(org_id) OR (audience = 'interchapter' AND public.is_org_member(recipient_org_id)));
-- Officers write to a chapter they have a proposal with.
CREATE OR REPLACE FUNCTION public.can_message_chapter(p_org_id uuid, p_other_org_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_permission(p_org_id, 'manage_interchapter') AND EXISTS (SELECT 1 FROM public.interchapter_proposals p
    WHERE (p.proposing_org_id, p.target_org_id) IN ((p_org_id, p_other_org_id), (p_other_org_id, p_org_id)));
$$;
REVOKE ALL ON FUNCTION public.can_message_chapter(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_message_chapter(uuid, uuid) TO authenticated, service_role;
DROP POLICY IF EXISTS messages_insert_as_self ON public.messages;
CREATE POLICY messages_insert_as_self ON public.messages FOR INSERT TO authenticated
  WITH CHECK (sender_id = (SELECT auth.uid()) AND public.is_org_member(org_id)
    AND ((audience IS DISTINCT FROM 'interchapter' AND recipient_org_id IS NULL)
      OR (audience = 'interchapter' AND public.can_message_chapter(org_id, recipient_org_id))));

NOTIFY pgrst, 'reload schema';
