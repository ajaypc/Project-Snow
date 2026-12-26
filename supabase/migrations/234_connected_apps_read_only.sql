-- Someone can connect an AI app to TouseOS and let it read what they can read
-- (docs/mcp.md). The pass that app gets is a normal sign-in pass, so without
-- this it could also skip our MCP server, call the database directly, and
-- change whatever the person can change.
--
-- Now, with a connected app's pass:
--   * every request is read-only
--   * of the functions, only the two our MCP server needs can be called
--   * private messages, conduct cases, votes and similar records don't show
--   * files can't be opened or changed
-- Such a pass always carries `client_id`; signing in to TouseOS itself never
-- does, so nothing changes for people using the app. No rows are touched.

CREATE OR REPLACE FUNCTION public.is_connected_app()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'client_id' IS NOT NULL
$$;

COMMENT ON FUNCTION public.is_connected_app() IS
  'True when the request is made with the pass of a connected AI app, not by someone signed in to TouseOS.';

CREATE OR REPLACE FUNCTION public.limit_connected_apps()
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_path text := coalesce(current_setting('request.path', true), '');
BEGIN
  IF NOT public.is_connected_app() THEN
    RETURN;
  END IF;
  PERFORM set_config('transaction_read_only', 'on', true);
  -- Some functions skip access rules and return private details, such as phone numbers.
  IF v_path LIKE '%/rpc/%' AND v_path !~ '/rpc/(effective_permissions|my_suspended_memberships)$' THEN
    RAISE insufficient_privilege USING MESSAGE = 'A connected app can''t use this.';
  END IF;
END;
$$;

COMMENT ON FUNCTION public.limit_connected_apps() IS
  'Runs before every API request (pgrst.db_pre_request) and limits the ones made by connected AI apps.';

-- Every API role runs these, so every API role must be allowed to.
REVOKE ALL ON FUNCTION public.is_connected_app(), public.limit_connected_apps() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_connected_app(), public.limit_connected_apps() TO anon, authenticated, service_role;

-- RESTRICTIVE: this applies on top of the rules a table already has.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'chat_messages', 'chat_message_reactions', 'chat_message_reads', 'chat_room_members', 'chat_rooms', 'chat_screenshot_alerts',
    'messages', 'message_deliveries', 'scheduled_messages', 'pnm_texts',
    'greekmatch_blocks', 'greekmatch_interactions', 'greekmatch_matches', 'greekmatch_messages', 'greekmatch_profiles',
    'standards_cases', 'sanction_obligations', 'incident_reports', 'sports_injuries', 'sports_waivers', 'hardship_requests',
    'coaching_notes', 'account_requests', 'form_responses',
    'pnm_evaluations', 'pnm_bid_votes', 'pnm_bid_ballots', 'club_election_votes', 'event_poll_votes',
    'payments', 'event_pnm_invites', 'org_join_links', 'org_officer_invites', 'plaid_connections', 'push_subscriptions'
  ] LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      RAISE EXCEPTION 'Table % does not exist', t;
    END IF;
    EXECUTE format('DROP POLICY IF EXISTS connected_apps_hidden ON public.%I', t);
    EXECUTE format('CREATE POLICY connected_apps_hidden ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (SELECT public.is_connected_app())) WITH CHECK (NOT (SELECT public.is_connected_app()))', t);
  END LOOP;
END;
$$;

DROP POLICY IF EXISTS connected_apps_no_files ON storage.objects;
CREATE POLICY connected_apps_no_files ON storage.objects
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (SELECT public.is_connected_app()))
  WITH CHECK (NOT (SELECT public.is_connected_app()));

ALTER ROLE authenticator SET pgrst.db_pre_request = 'public.limit_connected_apps';
NOTIFY pgrst, 'reload config';
NOTIFY pgrst, 'reload schema';
