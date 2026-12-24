-- Rules that asked "is this any officer?" now ask for the permission the page
-- asks for, so the database allows what the app shows, and a seat that carries
-- the permission works. Run after 227 (has_any_permission). Safe to run again.

-- Adding, changing and deleting ------------------------------------------------
-- org: how to find the chapter when the table has no org_id of its own.
DO $$
DECLARE r record; p record; ask text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('alumni_campaigns',             ARRAY['manage_alumni'], 'org_id'),
    ('alumni_profiles',              ARRAY['manage_alumni', 'edit_roster'], 'org_id'),
    ('big_little_matches',           ARRAY['edit_roster', 'manage_recruitment'], 'org_id'),
    ('club_election_candidates',     ARRAY['edit_roster'], 'org_id'),
    ('club_elections',               ARRAY['manage_org_settings'], 'org_id'),
    ('club_membership_applications', ARRAY['edit_roster'], 'org_id'),
    ('club_service_goals',           ARRAY['edit_roster'], 'org_id'),
    ('collab_posts',                 ARRAY['manage_social'], 'org_id'),
    ('document_folders',             ARRAY['manage_documents'], 'org_id'),
    ('documents',                    ARRAY['manage_documents'], 'org_id'),
    ('event_photo_prompt_batches',   ARRAY['manage_events', 'manage_social'], 'org_id'),
    ('event_polls',                  ARRAY['manage_events'], 'public.event_org_id(event_id)'),
    ('greek_trip_drivers',           ARRAY['manage_travel', 'edit_roster'], 'org_id'),
    ('greek_trip_riders',            ARRAY['manage_travel', 'edit_roster'], 'org_id'),
    ('nme_modules',                  ARRAY['manage_nme', 'edit_roster', 'manage_org_settings'], 'org_id'),
    ('org_location_presets',         ARRAY['manage_events', 'manage_travel'], 'org_id'),
    ('pnm_enrichment_logs',          ARRAY['manage_recruitment'], 'org_id'),
    ('pnm_relationships',            ARRAY['manage_recruitment'], '(SELECT l.org_id FROM public.pnm_leads l WHERE l.id = pnm_id)'),
    ('pnm_rush_matches',             ARRAY['manage_recruitment', 'view_recruitment'], 'org_id'),
    ('pr_compliance_reviews',        ARRAY['manage_social'], 'org_id'),
    ('risk_checklists',              ARRAY['manage_incidents', 'manage_events'], 'org_id'),
    ('risk_checklist_items',         ARRAY['manage_incidents', 'manage_events'], 'org_id'),
    ('sports_equipment',             ARRAY['manage_equipment', 'admin'], 'org_id'),
    ('sports_equipment_assignments', ARRAY['manage_equipment', 'admin'], '(SELECT e.org_id FROM public.sports_equipment e WHERE e.id = equipment_id)'),
    ('sports_travel_trips',          ARRAY['manage_travel'], 'org_id'),
    ('sports_travel_roster',         ARRAY['manage_travel'], '(SELECT t.org_id FROM public.sports_travel_trips t WHERE t.id = trip_id)'),
    ('sports_trip_costs',            ARRAY['manage_travel'], '(SELECT t.org_id FROM public.sports_travel_trips t WHERE t.id = trip_id)'),
    ('study_hours_goal_overrides',   ARRAY['manage_study_hours', 'edit_roster'], 'org_id'),
    ('vendors',                      ARRAY['manage_vendors', 'manage_events'], 'org_id'),
    ('yearbook_sections',            ARRAY['manage_social'], 'org_id')
  ) v(tbl, perms, org) LOOP
    FOR p IN SELECT policyname FROM pg_policies
      WHERE schemaname = 'public' AND tablename = r.tbl AND permissive = 'PERMISSIVE' AND cmd IN ('INSERT', 'UPDATE', 'DELETE') LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, r.tbl);
    END LOOP;
    ask := format('public.has_any_permission(%s, %L::text[])', r.org, r.perms);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (%s)', r.tbl || '_add', r.tbl, ask);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (%s) WITH CHECK (%s)', r.tbl || '_change', r.tbl, ask, ask);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (%s)', r.tbl || '_delete', r.tbl, ask);
  END LOOP;
END $$;

-- Tables with an extra condition, or a rule per action.
DO $$
DECLARE p record;
BEGIN
  FOR p IN SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public' AND permissive = 'PERMISSIVE'
    AND ((tablename IN ('attendance_point_rules', 'event_pnm_invites', 'pnm_leads', 'pnm_texts', 'sms_templates'))
      OR (tablename IN ('events', 'event_rsvps', 'interchapter_proposals', 'member_point_entries', 'member_profiles', 'nme_progress', 'photo_albums', 'event_debriefs', 'sports_waivers') AND cmd IN ('INSERT', 'UPDATE', 'DELETE'))
      OR (tablename IN ('photos', 'photo_requests') AND cmd = 'UPDATE')) LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
  END LOOP;
END $$;

-- Events: the risk manager's checklist also marks its event.
CREATE POLICY events_add ON public.events FOR INSERT TO authenticated WITH CHECK (public.has_permission(org_id, 'manage_events'));
CREATE POLICY events_change ON public.events FOR UPDATE TO authenticated
  USING (public.has_any_permission(org_id, ARRAY['manage_events', 'manage_incidents']))
  WITH CHECK (public.has_any_permission(org_id, ARRAY['manage_events', 'manage_incidents']));
CREATE POLICY events_delete ON public.events FOR DELETE TO authenticated USING (public.has_permission(org_id, 'manage_events'));
CREATE POLICY event_debriefs_add ON public.event_debriefs FOR INSERT TO authenticated
  WITH CHECK (public.has_any_permission(org_id, ARRAY['manage_events', 'manage_incidents']) AND submitted_by = (SELECT auth.uid()));
CREATE POLICY event_debriefs_change ON public.event_debriefs FOR UPDATE TO authenticated
  USING (public.has_any_permission(org_id, ARRAY['manage_events', 'manage_incidents']))
  WITH CHECK (public.has_any_permission(org_id, ARRAY['manage_events', 'manage_incidents']));

-- The door: whoever manages events or guest lists, scans tickets, or was given
-- the door for this event only.
CREATE OR REPLACE FUNCTION public.can_run_event_door(p_event_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_event_permission(p_event_id, 'scan_tickets') OR public.has_event_permission(p_event_id, 'manage_guest_lists')
    OR public.has_permission(public.event_org_id(p_event_id), 'manage_events');
$$;
REVOKE ALL ON FUNCTION public.can_run_event_door(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_run_event_door(uuid) TO authenticated, service_role;
CREATE POLICY event_rsvps_add ON public.event_rsvps FOR INSERT TO authenticated
  WITH CHECK (public.can_run_event_door(event_id) OR (public.is_org_member(public.event_org_id(event_id))
    AND public.is_own_member_profile(member_id, public.event_org_id(event_id)) AND (user_id IS NULL OR user_id = (SELECT auth.uid()))));
CREATE POLICY event_rsvps_change ON public.event_rsvps FOR UPDATE TO authenticated
  USING (public.can_run_event_door(event_id) OR (public.is_org_member(public.event_org_id(event_id)) AND public.is_own_member_profile(member_id, public.event_org_id(event_id))))
  WITH CHECK (public.can_run_event_door(event_id) OR (public.is_org_member(public.event_org_id(event_id)) AND public.is_own_member_profile(member_id, public.event_org_id(event_id))));
CREATE POLICY event_rsvps_delete ON public.event_rsvps FOR DELETE TO authenticated
  USING (public.can_run_event_door(event_id) OR (public.is_org_member(public.event_org_id(event_id)) AND public.is_own_member_profile(member_id, public.event_org_id(event_id))));

-- Points
CREATE POLICY attendance_point_rules_read ON public.attendance_point_rules FOR SELECT TO authenticated USING (public.is_org_member(org_id));
CREATE POLICY attendance_point_rules_write ON public.attendance_point_rules FOR ALL TO authenticated
  USING (public.has_any_permission(org_id, ARRAY['manage_events', 'edit_roster', 'manage_org_settings']))
  WITH CHECK (public.has_any_permission(org_id, ARRAY['manage_events', 'edit_roster', 'manage_org_settings']));
CREATE POLICY member_point_entries_add ON public.member_point_entries FOR INSERT TO authenticated
  WITH CHECK (public.has_any_permission(org_id, ARRAY['manage_points', 'manage_events', 'edit_roster'])
    AND EXISTS (SELECT 1 FROM public.member_profiles mp WHERE mp.id = member_id AND mp.org_id = member_point_entries.org_id));
CREATE POLICY member_point_entries_change ON public.member_point_entries FOR UPDATE TO authenticated
  USING (public.has_any_permission(org_id, ARRAY['manage_points', 'manage_events', 'edit_roster']))
  WITH CHECK (public.has_any_permission(org_id, ARRAY['manage_points', 'manage_events', 'edit_roster'])
    AND EXISTS (SELECT 1 FROM public.member_profiles mp WHERE mp.id = member_id AND mp.org_id = member_point_entries.org_id));
CREATE POLICY member_point_entries_delete ON public.member_point_entries FOR DELETE TO authenticated
  USING (public.has_any_permission(org_id, ARRAY['manage_points', 'manage_events', 'edit_roster']));

-- Member profiles: your own, or anyone's if you edit the roster.
CREATE POLICY member_profiles_add ON public.member_profiles FOR INSERT TO authenticated WITH CHECK (public.has_permission(org_id, 'edit_roster'));
CREATE POLICY member_profiles_change ON public.member_profiles FOR UPDATE TO authenticated
  USING (public.has_permission(org_id, 'edit_roster') OR (user_id = (SELECT auth.uid()) AND public.is_org_member(org_id)))
  WITH CHECK (public.has_permission(org_id, 'edit_roster') OR (user_id = (SELECT auth.uid()) AND public.is_org_member(org_id)));
CREATE POLICY member_profiles_delete ON public.member_profiles FOR DELETE TO authenticated USING (public.has_permission(org_id, 'edit_roster'));

CREATE POLICY nme_progress_add ON public.nme_progress FOR INSERT TO authenticated
  WITH CHECK (public.has_any_permission(org_id, ARRAY['manage_nme', 'edit_roster']) OR (public.is_org_member(org_id) AND public.is_own_member_profile(member_id, org_id)));
CREATE POLICY nme_progress_change ON public.nme_progress FOR UPDATE TO authenticated
  USING (public.has_any_permission(org_id, ARRAY['manage_nme', 'edit_roster']) OR (public.is_org_member(org_id) AND public.is_own_member_profile(member_id, org_id)))
  WITH CHECK (public.has_any_permission(org_id, ARRAY['manage_nme', 'edit_roster']) OR (public.is_org_member(org_id) AND public.is_own_member_profile(member_id, org_id)));
CREATE POLICY nme_progress_delete ON public.nme_progress FOR DELETE TO authenticated USING (public.has_any_permission(org_id, ARRAY['manage_nme', 'edit_roster']));

-- Waivers: your own, or whoever collects them. Everyone still reads which are
-- done, because the travel list shows who is cleared to go.
CREATE POLICY sports_waivers_add ON public.sports_waivers FOR INSERT TO authenticated
  WITH CHECK (public.has_any_permission(org_id, ARRAY['manage_waivers', 'edit_roster', 'manage_forms']) OR (public.is_org_member(org_id) AND public.is_own_member_profile(member_id, org_id)));
CREATE POLICY sports_waivers_change ON public.sports_waivers FOR UPDATE TO authenticated
  USING (public.has_any_permission(org_id, ARRAY['manage_waivers', 'edit_roster', 'manage_forms']) OR (public.is_org_member(org_id) AND public.is_own_member_profile(member_id, org_id)))
  WITH CHECK (public.has_any_permission(org_id, ARRAY['manage_waivers', 'edit_roster', 'manage_forms']) OR (public.is_org_member(org_id) AND public.is_own_member_profile(member_id, org_id)));
CREATE POLICY sports_waivers_delete ON public.sports_waivers FOR DELETE TO authenticated
  USING (public.has_any_permission(org_id, ARRAY['manage_waivers', 'edit_roster', 'manage_forms']));

-- Photos
CREATE POLICY photo_albums_add ON public.photo_albums FOR INSERT TO authenticated
  WITH CHECK (public.has_any_permission(org_id, ARRAY['approve_photos', 'manage_events', 'manage_social']) OR (public.is_org_member(org_id) AND coalesce(allow_member_upload, true)));
CREATE POLICY photo_albums_change ON public.photo_albums FOR UPDATE TO authenticated
  USING (public.has_any_permission(org_id, ARRAY['approve_photos', 'manage_events'])) WITH CHECK (public.has_any_permission(org_id, ARRAY['approve_photos', 'manage_events']));
CREATE POLICY photo_albums_delete ON public.photo_albums FOR DELETE TO authenticated USING (public.has_any_permission(org_id, ARRAY['approve_photos', 'manage_events']));
CREATE POLICY photos_change ON public.photos FOR UPDATE TO authenticated
  USING (public.has_any_permission(org_id, ARRAY['approve_photos', 'manage_events'])) WITH CHECK (public.has_any_permission(org_id, ARRAY['approve_photos', 'manage_events']));
CREATE POLICY photo_requests_change ON public.photo_requests FOR UPDATE TO authenticated
  USING (public.has_permission(org_id, 'manage_social')) WITH CHECK (public.has_permission(org_id, 'manage_social'));

-- Event proposals: either side may answer, but a chapter can't accept its own.
CREATE POLICY interchapter_proposals_add ON public.interchapter_proposals FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(proposing_org_id, 'manage_events') AND status = 'pending' AND proposing_org_id <> target_org_id);
CREATE POLICY interchapter_proposals_change ON public.interchapter_proposals FOR UPDATE TO authenticated
  USING (public.has_permission(proposing_org_id, 'manage_events') OR public.has_permission(target_org_id, 'manage_events'))
  WITH CHECK (public.has_permission(proposing_org_id, 'manage_events') OR public.has_permission(target_org_id, 'manage_events'));
CREATE OR REPLACE FUNCTION public.trg_interchapter_proposals_answer()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN RETURN NEW; END IF;
  IF (NEW.proposing_org_id, NEW.target_org_id) IS DISTINCT FROM (OLD.proposing_org_id, OLD.target_org_id) THEN
    RAISE EXCEPTION 'A proposal stays between the same two chapters.' USING ERRCODE = '42501';
  END IF;
  -- After a counter-proposal the first chapter is the one that answers.
  IF NEW.status = 'accepted' AND OLD.status <> 'accepted' AND NOT public.has_permission(
    CASE WHEN OLD.status = 'counter_proposed' THEN OLD.proposing_org_id ELSE OLD.target_org_id END, 'manage_events') THEN
    RAISE EXCEPTION 'The other chapter has to accept this proposal.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_interchapter_proposals_answer ON public.interchapter_proposals;
CREATE TRIGGER trg_interchapter_proposals_answer BEFORE UPDATE ON public.interchapter_proposals
  FOR EACH ROW EXECUTE FUNCTION public.trg_interchapter_proposals_answer();

-- Recruits: the recruitment team works on them; whoever runs events can see them, to invite them.
CREATE POLICY pnm_leads_read ON public.pnm_leads FOR SELECT TO authenticated USING (public.has_any_permission(org_id, ARRAY['view_recruitment', 'manage_recruitment', 'manage_events']));
CREATE POLICY pnm_leads_write ON public.pnm_leads FOR ALL TO authenticated USING (public.has_permission(org_id, 'manage_recruitment')) WITH CHECK (public.has_permission(org_id, 'manage_recruitment'));
CREATE POLICY pnm_texts_team ON public.pnm_texts FOR ALL TO authenticated
  USING (public.has_any_permission(org_id, ARRAY['manage_recruitment', 'send_mass_texts'])) WITH CHECK (public.has_any_permission(org_id, ARRAY['manage_recruitment', 'send_mass_texts']));
CREATE POLICY sms_templates_team ON public.sms_templates FOR ALL TO authenticated
  USING (public.has_any_permission(org_id, ARRAY['manage_recruitment', 'send_mass_texts'])) WITH CHECK (public.has_any_permission(org_id, ARRAY['manage_recruitment', 'send_mass_texts']));
CREATE POLICY event_pnm_invites_read ON public.event_pnm_invites FOR SELECT TO authenticated
  USING (public.has_any_permission(org_id, ARRAY['view_recruitment', 'manage_recruitment', 'manage_events', 'manage_guest_lists', 'scan_tickets']));
CREATE POLICY event_pnm_invites_write ON public.event_pnm_invites FOR ALL TO authenticated
  USING (public.has_any_permission(org_id, ARRAY['manage_recruitment', 'manage_events'])) WITH CHECK (public.has_any_permission(org_id, ARRAY['manage_recruitment', 'manage_events']));

-- Reading ------------------------------------------------------------------------
DROP POLICY IF EXISTS pnm_enrichment_logs_org ON public.pnm_enrichment_logs;
CREATE POLICY pnm_enrichment_logs_org ON public.pnm_enrichment_logs FOR SELECT TO authenticated USING (public.has_any_permission(org_id, ARRAY['view_recruitment', 'manage_recruitment']));
DROP POLICY IF EXISTS pnm_rush_matches_org_select ON public.pnm_rush_matches;
CREATE POLICY pnm_rush_matches_org_select ON public.pnm_rush_matches FOR SELECT TO authenticated USING (public.has_any_permission(org_id, ARRAY['view_recruitment', 'manage_recruitment']));
DROP POLICY IF EXISTS pnm_relationships_org_select ON public.pnm_relationships;
CREATE POLICY pnm_relationships_org_select ON public.pnm_relationships FOR SELECT TO authenticated
  USING (public.has_any_permission((SELECT l.org_id FROM public.pnm_leads l WHERE l.id = pnm_id), ARRAY['view_recruitment', 'manage_recruitment']));
DROP POLICY IF EXISTS pnm_evaluations_org_insert ON public.pnm_evaluations;
CREATE POLICY pnm_evaluations_org_insert ON public.pnm_evaluations FOR INSERT TO authenticated
  WITH CHECK ((evaluator_id IS NULL OR evaluator_id = (SELECT auth.uid()))
    AND public.has_any_permission((SELECT l.org_id FROM public.pnm_leads l WHERE l.id = pnm_id), ARRAY['view_recruitment', 'manage_recruitment']));
-- People applying to join a club leave their email and notes.
DROP POLICY IF EXISTS club_membership_applications_select_merged ON public.club_membership_applications;
CREATE POLICY club_membership_applications_select_merged ON public.club_membership_applications FOR SELECT TO authenticated USING (public.has_any_permission(org_id, ARRAY['edit_roster', 'manage_org_settings']));
-- Donors' names and emails, including those who asked to stay anonymous.
DROP POLICY IF EXISTS donations_select_org ON public.donations;
CREATE POLICY donations_select_org ON public.donations FOR SELECT TO authenticated USING (public.has_any_permission(org_id, ARRAY['manage_philanthropy', 'view_payments']));
-- Form answers: your own, or those of a form you run. Trip organizers check waivers.
DROP POLICY IF EXISTS form_responses_select_merged ON public.form_responses;
CREATE POLICY form_responses_select_merged ON public.form_responses FOR SELECT TO authenticated
  USING (member_id IN (SELECT mp.id FROM public.member_profiles mp WHERE mp.user_id = (SELECT auth.uid()))
    OR EXISTS (SELECT 1 FROM public.forms f WHERE f.id = form_id
      AND public.has_any_permission(f.org_id, ARRAY['manage_forms', 'manage_documents', 'manage_org_settings', 'manage_travel', 'edit_roster'])));

-- Functions ------------------------------------------------------------------------
-- Only the check changes; the rest of each function stays as it is.
DO $$
DECLARE r record; v_fn regprocedure; v_old text; v_new text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('event_door_check_in', 'NOT public.is_org_officer(v_event.org_id)', 'NOT public.can_run_event_door(p_event_id)'),
    ('event_door_undo_check_in', 'NOT public.is_org_officer(v_org)', 'NOT public.can_run_event_door(p_event_id)'),
    ('protect_event_rsvp_checkin', 'is_org_officer(event_org_id(NEW.event_id))', 'can_run_event_door(NEW.event_id)'),
    ('trg_event_rsvps_capacity', 'public.is_org_officer(v_org)', 'public.can_run_event_door(NEW.event_id)'),
    ('study_hours_verify_guard', 'public.is_org_officer(NEW.org_id)', 'public.has_any_permission(NEW.org_id, ARRAY[''manage_study_hours'', ''edit_roster''])'),
    ('greek_trip_rsvps_confirm_guard', 'public.is_org_officer(v_org)', 'public.can_manage_org_travel(v_org)')
  ) v(fn, was, becomes) LOOP
    SELECT p.oid::regprocedure INTO STRICT v_fn FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = r.fn;
    v_old := pg_get_functiondef(v_fn);
    v_new := replace(v_old, r.was, r.becomes);
    IF v_new <> v_old THEN EXECUTE v_new;
    ELSIF position(r.becomes IN v_old) = 0 THEN RAISE EXCEPTION 'Function % does not check officers the way this change expects', r.fn;
    END IF;
  END LOOP;
END $$;

-- An officer could change their own role label, status or dues status on their profile.
CREATE OR REPLACE FUNCTION public.protect_member_profile_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_end_user_session() THEN RETURN NEW; END IF;
  IF NEW.org_id IS DISTINCT FROM OLD.org_id THEN
    RAISE EXCEPTION 'A member profile cannot be moved to another organization' USING ERRCODE = '42501';
  END IF;
  -- Roster editors, and the database's own updates after an officer's change
  -- (a new role, a paid charge, a check-in).
  IF has_permission(OLD.org_id, 'edit_roster') OR (pg_trigger_depth() > 1 AND is_org_officer(OLD.org_id)) THEN RETURN NEW; END IF;
  IF (NEW.user_id, NEW.role, NEW.membership_status, NEW.payment_status, NEW.attendance_rate, NEW.forms_completed, NEW.forms_required, NEW.notes)
     IS DISTINCT FROM
     (OLD.user_id, OLD.role, OLD.membership_status, OLD.payment_status, OLD.attendance_rate, OLD.forms_completed, OLD.forms_required, OLD.notes) THEN
    RAISE EXCEPTION 'Only an officer can change this field' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

-- Files --------------------------------------------------------------------------
-- Any member could list and download every receipt and private document from
-- file storage. A file now follows the record it belongs to.
CREATE OR REPLACE FUNCTION public.can_read_storage_object(p_bucket text, p_name text, p_owner text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT can_access_storage_object(p_bucket, p_name) AND (
    p_owner = (SELECT auth.uid())::text
    OR CASE p_bucket
      WHEN 'receipts' THEN is_org_officer(storage_object_org_id(p_name))
      WHEN 'documents' THEN is_org_officer(storage_object_org_id(p_name)) OR NOT EXISTS (
        SELECT 1 FROM documents d LEFT JOIN document_versions v ON v.document_id = d.id
        WHERE d.org_id = storage_object_org_id(p_name) AND d.is_private
          AND (d.storage_path IN (p_name, 'storage:' || p_name) OR v.storage_path IN (p_name, 'storage:' || p_name)))
      ELSE true END);
$$;
REVOKE ALL ON FUNCTION public.can_read_storage_object(text, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_read_storage_object(text, text, text) TO authenticated, service_role;
DROP POLICY IF EXISTS org_files_select ON storage.objects;
CREATE POLICY org_files_select ON storage.objects FOR SELECT TO authenticated
  USING (public.can_read_storage_object(bucket_id, name, coalesce(owner::text, owner_id)));

-- Replacing or deleting someone else's file.
CREATE OR REPLACE FUNCTION public.can_manage_storage_object(p_bucket text, p_name text, p_owner text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT can_access_storage_object(p_bucket, p_name) AND (p_owner = (SELECT auth.uid())::text
    OR has_any_permission(storage_object_org_id(p_name), CASE p_bucket
      WHEN 'documents' THEN ARRAY['manage_documents', 'manage_travel']
      WHEN 'photos' THEN ARRAY['approve_photos', 'manage_events']
      WHEN 'receipts' THEN ARRAY['manage_payments', 'manage_budget']
      ELSE ARRAY[]::text[] END));
$$;

NOTIFY pgrst, 'reload schema';
