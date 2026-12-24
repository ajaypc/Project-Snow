-- A suspended member, officer or owner has no access, but can still see and
-- appeal decisions about them.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT * FROM no_plan();

CREATE FUNCTION pg_temp.u(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('f5000000-0000-0000-0000-0000000020' || lpad(n::text, 2, '0'))::uuid $$;
CREATE FUNCTION pg_temp.m(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('f2000000-0000-0000-0000-0000000020' || lpad(n::text, 2, '0'))::uuid $$;
CREATE FUNCTION pg_temp.org(n int DEFAULT 1) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('ff000000-0000-0000-0000-00000000020' || n)::uuid $$;
CREATE FUNCTION pg_temp.act_as(n int) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.u(int), pg_temp.m(int), pg_temp.org(int), pg_temp.act_as(int) TO authenticated;

INSERT INTO auth.users (id, email) SELECT pg_temp.u(n), 'a20-' || n || '@test.local' FROM generate_series(1, 5) n;
INSERT INTO organizations (id, name, type, invite_code, settings) VALUES
  (pg_temp.org(1), 'Suspended one', 'fraternity', 'A20ONE23', '{}'), (pg_temp.org(2), 'Suspended two', 'fraternity', 'A20TWO23', '{}');
INSERT INTO org_members (id, org_id, user_id, role, status) VALUES
  (pg_temp.u(1), pg_temp.org(1), pg_temp.u(1), 'owner', 'active'),
  (pg_temp.u(2), pg_temp.org(1), pg_temp.u(2), 'president', 'suspended'),
  (pg_temp.u(3), pg_temp.org(1), pg_temp.u(3), 'general_member', 'suspended'),
  (pg_temp.u(4), pg_temp.org(1), pg_temp.u(4), 'owner', 'suspended'),
  (pg_temp.u(5), pg_temp.org(1), pg_temp.u(5), 'president', 'active'),
  (gen_random_uuid(), pg_temp.org(2), pg_temp.u(3), 'general_member', 'active');
INSERT INTO member_profiles (id, org_id, user_id, full_name, email)
SELECT pg_temp.m(n), pg_temp.org(1), pg_temp.u(n), 'Person ' || n, 'a20-' || n || '@test.local' FROM generate_series(1, 5) n;
INSERT INTO events (id, org_id, title, starts_at, status) VALUES (pg_temp.m(90), pg_temp.org(1), 'Formal', now(), 'upcoming');
INSERT INTO standards_cases (id, org_id, respondent_id, case_type, description, status, resolved_at) VALUES
  (pg_temp.m(91), pg_temp.org(1), pg_temp.m(3), 'conduct', 'SECRET', 'resolved', now());
INSERT INTO sanction_obligations (org_id, case_id, member_id, kind, description) VALUES
  (pg_temp.org(1), pg_temp.m(91), pg_temp.m(3), 'education', 'Module'), (pg_temp.org(1), pg_temp.m(91), pg_temp.m(5), 'other', 'Someone else');

SET LOCAL ROLE authenticated;

-- a suspended president
SELECT pg_temp.act_as(2);
SELECT is(is_org_member(pg_temp.org()) OR is_org_officer(pg_temp.org()) OR is_org_admin(pg_temp.org()) OR is_org_president_or_owner(pg_temp.org())
  OR is_org_finance_officer(pg_temp.org()) OR is_org_budget_editor(pg_temp.org()) OR can_view_org_payments(pg_temp.org())
  OR org_role_in(pg_temp.org(), ARRAY['president']), false, 'a suspended president passes no membership check');
SELECT is(org_role(pg_temp.org()), NULL, 'and has no role');
SELECT is((SELECT count(*) FROM member_profiles) + (SELECT count(*) FROM events) + (SELECT count(*) FROM org_members) + (SELECT count(*) FROM audit_logs)
  + (SELECT count(*) FROM organizations), 0::bigint, 'they read nothing of the chapter');
UPDATE member_profiles SET full_name = 'Changed' WHERE id = pg_temp.m(5);
UPDATE org_members SET status = 'active' WHERE user_id = pg_temp.u(2);
SELECT throws_ok($$ INSERT INTO events (org_id, title, starts_at) VALUES (pg_temp.org(1), 'x', now()) $$, '42501', NULL, 'and add nothing');
RESET ROLE;
SELECT results_eq($$ SELECT mp.full_name, om.status::text FROM member_profiles mp, org_members om WHERE mp.id = pg_temp.m(5) AND om.id = pg_temp.u(2) $$,
  $$ VALUES ('Person 5', 'suspended') $$, 'nor change a member or lift their own suspension');
SET LOCAL ROLE authenticated;

-- a suspended member, active in another chapter
SELECT pg_temp.act_as(3);
SELECT results_eq($$ SELECT org_id, org_name FROM my_suspended_memberships() $$, $$ VALUES (pg_temp.org(1), 'Suspended one') $$, 'they are told which chapter suspended them');
SELECT is((SELECT array_agg(id) FROM organizations), ARRAY[pg_temp.org(2)], 'their other chapter still opens');
SELECT is((SELECT count(*) FROM standards_cases), 0::bigint, 'the case file stays closed');
SELECT results_eq($$ SELECT status, can_appeal FROM my_standards_decisions(pg_temp.org(1)) $$, $$ VALUES ('resolved', true) $$, 'they see the decision');
SELECT results_eq($$ SELECT description, status FROM my_standards_obligations(pg_temp.org(1)) $$, $$ VALUES ('Module', 'open') $$, 'and what they have to do, not what others have to');
SELECT is(file_standards_appeal(pg_temp.org(1), pg_temp.m(91), 'Please look again'), true, 'and can appeal');

-- the owner who is left
SELECT pg_temp.act_as(1);
SELECT results_eq($$ SELECT count(*) FROM my_suspended_memberships() $$, $$ VALUES (0::bigint) $$, 'someone active is not told they are suspended');
SELECT is((SELECT count(*) FROM member_profiles WHERE org_id = pg_temp.org(1)), 5::bigint, 'active people see the whole roster, suspended members included');
SELECT throws_ok($$ UPDATE org_members SET role = 'general_member' WHERE user_id = pg_temp.u(1) $$, '42501', NULL, 'a suspended owner is not the owner a chapter must keep');
UPDATE org_members SET status = 'active' WHERE user_id = pg_temp.u(2);
SELECT pg_temp.act_as(2);
SELECT is(is_org_officer(pg_temp.org()), true, 'lifting the suspension restores access');

-- alerts
RESET ROLE;
DELETE FROM notifications WHERE org_id = pg_temp.org(1);
INSERT INTO announcements (org_id, title, body) VALUES (pg_temp.org(1), 'Hello', 'All');
SELECT is((SELECT count(*) FROM notifications WHERE org_id = pg_temp.org(1) AND user_id IN (pg_temp.u(3), pg_temp.u(4))), 0::bigint, 'suspended members get no announcements');
SELECT ok((SELECT count(*) > 0 FROM notifications WHERE org_id = pg_temp.org(1)), 'the others do');

SET LOCAL ROLE anon;
SELECT throws_ok($$ SELECT * FROM my_suspended_memberships() $$, '42501', NULL, 'signed-out visitors cannot call the new functions');
SELECT throws_ok($$ SELECT * FROM my_standards_obligations(pg_temp.org(1)) $$, '42501', NULL, 'either of them');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
