-- Who sees standards, hardship and report entries in the audit log; appeals of
-- cases that closed by themselves; standards access through a seat.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT * FROM no_plan();

CREATE FUNCTION pg_temp.u(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('f5000000-0000-0000-0000-0000000019' || lpad(n::text, 2, '0'))::uuid $$;
CREATE FUNCTION pg_temp.m(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('f2000000-0000-0000-0000-0000000019' || lpad(n::text, 2, '0'))::uuid $$;
CREATE FUNCTION pg_temp.c(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('f9000000-0000-0000-0000-0000000019' || lpad(n::text, 2, '0'))::uuid $$;
CREATE FUNCTION pg_temp.org() RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT 'ff000000-0000-0000-0000-000000000191'::uuid $$;
CREATE FUNCTION pg_temp.act_as(n int) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true) $$;
CREATE FUNCTION pg_temp.seen() RETURNS text LANGUAGE sql AS
  $$ SELECT coalesce(string_agg(action, ',' ORDER BY action), '') FROM audit_logs WHERE org_id = pg_temp.org() AND action LIKE 't19%' $$;
GRANT EXECUTE ON FUNCTION pg_temp.u(int), pg_temp.m(int), pg_temp.c(int), pg_temp.org(), pg_temp.act_as(int), pg_temp.seen() TO authenticated;

INSERT INTO auth.users (id, email) SELECT pg_temp.u(n), 'a19-' || n || '@test.local' FROM generate_series(1, 7) n;
INSERT INTO organizations (id, name, type, invite_code, settings) VALUES (pg_temp.org(), 'Follow ups', 'fraternity', 'A19ONE23', '{}');
INSERT INTO org_members (org_id, user_id, role, status)
SELECT pg_temp.org(), pg_temp.u(n), r, 'active' FROM (VALUES
  (1, 'standards_chair'), (2, 'general_member'), (3, 'social_chair'), (4, 'treasurer'), (5, 'general_member'), (6, 'president'), (7, 'university_admin')) v(n, r);
INSERT INTO member_profiles (id, org_id, user_id, full_name, email)
SELECT pg_temp.m(n), pg_temp.org(), pg_temp.u(n), 'Person ' || n, 'a19-' || n || '@test.local' FROM generate_series(1, 7) n;

-- Person 5 is an ordinary member who holds a seat that carries the permission.
INSERT INTO org_positions (id, org_id, key, title) VALUES ('fa000000-0000-0000-0000-000000000191', pg_temp.org(), 'j_board', 'J-board');
INSERT INTO position_permissions (position_id, permission) VALUES
  ('fa000000-0000-0000-0000-000000000191', 'view_standards'), ('fa000000-0000-0000-0000-000000000191', 'manage_standards');
INSERT INTO org_position_holders (org_id, position_id, user_id, starts_on) VALUES
  (pg_temp.org(), 'fa000000-0000-0000-0000-000000000191', pg_temp.u(5), current_date - 2);

INSERT INTO standards_cases (id, org_id, respondent_id, case_type, description, status, resolved_at)
SELECT pg_temp.c(n), pg_temp.org(), pg_temp.m(m), 'conduct', 'x', 'resolved', now() - interval '3 days'
FROM (VALUES (1, 2), (2, 2), (3, 5), (4, 2)) v(n, m);
INSERT INTO sanction_obligations (id, org_id, case_id, member_id, kind, description)
SELECT pg_temp.c(10 + n), pg_temp.org(), pg_temp.c(n), pg_temp.m(m), 'education', 'Module' FROM (VALUES (1, 2), (3, 5), (4, 2)) v(n, m);
INSERT INTO audit_logs (org_id, actor_id, action, resource_type) VALUES
  (pg_temp.org(), pg_temp.u(1), 't19_case', 'standards_cases'), (pg_temp.org(), pg_temp.u(2), 't19_hardship', 'hardship_requests'),
  (pg_temp.org(), pg_temp.u(2), 't19_report', 'greekmatch_profiles'), (pg_temp.org(), pg_temp.u(6), 't19_event', 'events'),
  (pg_temp.org(), NULL, 't19_untyped', NULL);

SET LOCAL ROLE authenticated;

-- the audit log
SELECT pg_temp.act_as(3); SELECT is(pg_temp.seen(), 't19_event,t19_untyped', 'a social chair sees ordinary entries only');
SELECT pg_temp.act_as(4); SELECT is(pg_temp.seen(), 't19_event,t19_hardship,t19_untyped', 'the treasurer also sees dues help, not cases');
SELECT pg_temp.act_as(1); SELECT is(pg_temp.seen(), 't19_case,t19_event,t19_untyped', 'the standards chair also sees cases, not dues help');
SELECT pg_temp.act_as(6); SELECT is(pg_temp.seen(), 't19_case,t19_event,t19_hardship,t19_untyped', 'the president sees both, but not who reported a profile');
SELECT pg_temp.act_as(2); SELECT is(pg_temp.seen(), '', 'a member sees none of it');

-- a seat that carries the permission
SELECT pg_temp.act_as(5);
SELECT lives_ok($$ INSERT INTO standards_cases (org_id, case_type, description) VALUES (pg_temp.org(), 'other', 'from the board') $$, 'a seat holder opens a case');
SELECT lives_ok($$ INSERT INTO sanction_obligations (org_id, case_id, member_id, kind, description) VALUES (pg_temp.org(), pg_temp.c(2), pg_temp.m(2), 'other', 'Write a letter') $$, 'adds an obligation');
UPDATE standards_cases SET notes = 'seen' WHERE id = pg_temp.c(2);
SELECT is((SELECT notes FROM standards_cases WHERE id = pg_temp.c(2)), 'seen', 'and updates a case');
UPDATE standards_cases SET notes = 'mine' WHERE id = pg_temp.c(3);
UPDATE sanction_obligations SET status = 'done' WHERE id = pg_temp.c(13);
SELECT results_eq($$ SELECT c.notes, o.status FROM standards_cases c JOIN sanction_obligations o ON o.case_id = c.id WHERE c.id = pg_temp.c(3) $$,
  $$ VALUES (NULL::text, 'open') $$, 'but not a case about themselves');
SELECT pg_temp.act_as(3);
SELECT throws_ok($$ INSERT INTO standards_cases (org_id, case_type, description) VALUES (pg_temp.org(), 'other', 'x') $$, '42501', NULL, 'an officer without the permission cannot open one');
SELECT is((SELECT count(*) FROM sanction_obligations), 0::bigint, 'or read obligations');
SELECT pg_temp.act_as(7);
SELECT is((SELECT count(*) > 0 FROM sanction_obligations), true, 'someone who may only view cases reads the obligations');
UPDATE sanction_obligations SET status = 'waived';
UPDATE standards_cases SET status = 'closed';
SELECT is((SELECT count(*) FROM standards_cases WHERE status = 'closed') + (SELECT count(*) FROM sanction_obligations WHERE status = 'waived'), 0::bigint, 'and changes nothing');

-- closing by itself keeps the appeal; closing by an officer ends it
SELECT pg_temp.act_as(1);
UPDATE sanction_obligations SET status = 'done', completed_at = now() WHERE id = pg_temp.c(11);
SELECT results_eq($$ SELECT status, closed_automatically, resolved_at < now() - interval '2 days' FROM standards_cases WHERE id = pg_temp.c(1) $$,
  $$ VALUES ('closed', true, true) $$, 'a case closes by itself and keeps its decision date');
UPDATE standards_cases SET status = 'closed' WHERE id = pg_temp.c(4);
UPDATE sanction_obligations SET status = 'done' WHERE id = pg_temp.c(14);
SELECT is((SELECT closed_automatically FROM standards_cases WHERE id = pg_temp.c(4)), false, 'one an officer closed is not marked, even when the rest is done later');
SELECT pg_temp.act_as(2);
SELECT results_eq($$ SELECT id, can_appeal FROM my_standards_decisions(pg_temp.org()) WHERE status = 'closed' ORDER BY id $$,
  $$ VALUES (pg_temp.c(1), true), (pg_temp.c(4), false) $$, 'the member can appeal the first, not the second');
SELECT is(file_standards_appeal(pg_temp.org(), pg_temp.c(4), 'x'), false, 'the second is refused');
SELECT is(file_standards_appeal(pg_temp.org(), pg_temp.c(1), 'I had paid already'), true, 'the first is accepted');
SELECT is(file_standards_appeal(pg_temp.org(), pg_temp.c(1), 'x'), false, 'once');
SELECT pg_temp.act_as(1);
SELECT results_eq($$ SELECT status, closed_automatically FROM standards_cases WHERE id = pg_temp.c(1) $$, $$ VALUES ('appealed', false) $$, 'and is open for review again');

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
