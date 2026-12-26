-- What a connected AI app's pass can and can't do. Run with: supabase test db
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT * FROM no_plan();

INSERT INTO auth.users (id, email) VALUES ('f6000000-0000-0000-0000-000000000261', 'a26-owner@test.local');
INSERT INTO organizations (id, name, type, invite_code, settings) VALUES ('ff000000-0000-0000-0000-000000000261', 'Connected', 'fraternity', 'A26ONE26', '{}');
INSERT INTO org_members (org_id, user_id, role, status) VALUES ('ff000000-0000-0000-0000-000000000261', 'f6000000-0000-0000-0000-000000000261', 'owner', 'active');
INSERT INTO tasks (org_id, title, created_by) VALUES ('ff000000-0000-0000-0000-000000000261', 'A task', 'f6000000-0000-0000-0000-000000000261');
INSERT INTO standards_cases (org_id, respondent_name, case_type, description) VALUES ('ff000000-0000-0000-0000-000000000261', 'Someone', 'conduct', 'Private');

SELECT ok((SELECT 'pgrst.db_pre_request=public.limit_connected_apps' = ANY (rolconfig) FROM pg_roles WHERE rolname = 'authenticator'), 'the check runs before every API request');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"f6000000-0000-0000-0000-000000000261","role":"authenticated"}', true);
SELECT set_config('request.path', '/rpc/is_org_member', true);
SELECT ok(NOT is_connected_app(), 'someone signed in to TouseOS is not a connected app');
SELECT lives_ok('SELECT limit_connected_apps()', 'and may call any function they could before');
SELECT is((SELECT count(*) FROM tasks), 1::bigint, 'they see their task');
SELECT is((SELECT count(*) FROM standards_cases), 1::bigint, 'and, as owner, the conduct case');
UPDATE tasks SET title = 'Changed';
SELECT is((SELECT title FROM tasks), 'Changed', 'and can save');

SELECT set_config('request.jwt.claims', '{"sub":"f6000000-0000-0000-0000-000000000261","role":"authenticated","client_id":"f1000000-0000-0000-0000-000000000261"}', true);
SELECT ok(is_connected_app(), 'the same person''s AI app is a connected app');
SELECT is((SELECT count(*) FROM tasks), 1::bigint, 'it sees their task');
SELECT is((SELECT count(*) FROM standards_cases), 0::bigint, 'but not the conduct case');
SELECT throws_ok('SELECT limit_connected_apps()', '42501', 'A connected app can''t use this.', 'and other functions are refused');
SELECT throws_ok($$INSERT INTO chat_rooms (org_id, name, room_type) VALUES ('ff000000-0000-0000-0000-000000000261', 'x', 'channel')$$, '42501', NULL, 'and it can''t add to a hidden table');
SELECT throws_ok($$INSERT INTO storage.objects (bucket_id, name) VALUES ('org-files', 'ff000000-0000-0000-0000-000000000261/x.pdf')$$, '42501', NULL, 'or add a file');
RESET ROLE;

-- A table that holds private records must be hidden from connected apps too.
SELECT is_empty($$
  SELECT c.relname FROM pg_class c
   WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
     AND c.relname ~ '^(chat_|greekmatch_|standards_|sanction_|incident_|hardship_)|_injuries$|_waivers$|_ballots$|_votes$|_invites$|_evaluations$'
     AND c.relname NOT IN ('governance_votes')
     AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND p.polname = 'connected_apps_hidden')
$$, 'every table with private records is hidden from connected apps');

-- Last, because nothing can be saved after it.
SELECT set_config('request.path', '/tasks', true);
SET LOCAL ROLE authenticated;
-- Not lives_ok: it undoes the setting when it returns.
SELECT is(limit_connected_apps()::text, '', 'reading a table is allowed');
SELECT is(current_setting('transaction_read_only'), 'on', 'and the request can''t change anything');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
