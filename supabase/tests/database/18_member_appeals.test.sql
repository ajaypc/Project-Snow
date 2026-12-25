-- Members see decisions about them and appeal once. Run with: supabase test db
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT * FROM no_plan();

INSERT INTO auth.users (id, email) VALUES
  ('f5000000-0000-0000-0000-000000000181', 'a18-chair@test.local'),
  ('f5000000-0000-0000-0000-000000000182', 'a18-member@test.local'),
  ('f5000000-0000-0000-0000-000000000183', 'a18-other@test.local'),
  ('f5000000-0000-0000-0000-000000000184', 'a18-removed@test.local');
INSERT INTO organizations (id, name, type, invite_code, settings) VALUES
  ('ff000000-0000-0000-0000-000000000181', 'Appeals one', 'fraternity', 'A18ONE23', '{}'),
  ('ff000000-0000-0000-0000-000000000182', 'Appeals two', 'fraternity', 'A18TWO23', '{}');
INSERT INTO org_members (org_id, user_id, role, status) VALUES
  ('ff000000-0000-0000-0000-000000000181', 'f5000000-0000-0000-0000-000000000181', 'standards_chair', 'active'),
  ('ff000000-0000-0000-0000-000000000181', 'f5000000-0000-0000-0000-000000000182', 'general_member', 'active'),
  ('ff000000-0000-0000-0000-000000000182', 'f5000000-0000-0000-0000-000000000182', 'general_member', 'active'),
  ('ff000000-0000-0000-0000-000000000181', 'f5000000-0000-0000-0000-000000000183', 'general_member', 'active'),
  ('ff000000-0000-0000-0000-000000000181', 'f5000000-0000-0000-0000-000000000184', 'general_member', 'removed');
INSERT INTO member_profiles (id, org_id, user_id, full_name, email) VALUES
  ('f2000000-0000-0000-0000-000000000181', 'ff000000-0000-0000-0000-000000000181', 'f5000000-0000-0000-0000-000000000181', 'Chair', 'a18-chair@test.local'),
  ('f2000000-0000-0000-0000-000000000182', 'ff000000-0000-0000-0000-000000000181', 'f5000000-0000-0000-0000-000000000182', 'Member', 'a18-member@test.local'),
  ('f2000000-0000-0000-0000-000000000184', 'ff000000-0000-0000-0000-000000000181', 'f5000000-0000-0000-0000-000000000184', 'Removed', 'a18-removed@test.local');
INSERT INTO standards_cases (id, org_id, respondent_id, case_type, description, notes, status, sanctions, resolved_at) VALUES
  ('f9000000-0000-0000-0000-000000000181', 'ff000000-0000-0000-0000-000000000181', 'f2000000-0000-0000-0000-000000000182', 'conduct', 'SECRET', 'SECRET', 'resolved', '{Fine}', now()),
  ('f9000000-0000-0000-0000-000000000182', 'ff000000-0000-0000-0000-000000000181', 'f2000000-0000-0000-0000-000000000182', 'dues', 'SECRET', 'SECRET', 'open', '{}', NULL),
  ('f9000000-0000-0000-0000-000000000183', 'ff000000-0000-0000-0000-000000000181', 'f2000000-0000-0000-0000-000000000182', 'dues', 'SECRET', 'SECRET', 'closed', '{}', now() - interval '1 day'),
  ('f9000000-0000-0000-0000-000000000184', 'ff000000-0000-0000-0000-000000000181', 'f2000000-0000-0000-0000-000000000181', 'conduct', 'about the chair', NULL, 'resolved', '{}', now()),
  ('f9000000-0000-0000-0000-000000000185', 'ff000000-0000-0000-0000-000000000181', 'f2000000-0000-0000-0000-000000000184', 'conduct', 'about a removed member', NULL, 'resolved', '{}', now()),
  ('f9000000-0000-0000-0000-000000000186', 'ff000000-0000-0000-0000-000000000181', NULL, 'conduct', 'nobody named', NULL, 'resolved', '{}', now());

CREATE FUNCTION pg_temp.act_as(p_user text) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true) $$;
CREATE FUNCTION pg_temp.appeal(p_case int, p_reason text DEFAULT 'I was not there', p_org text DEFAULT 'ff000000-0000-0000-0000-000000000181') RETURNS boolean LANGUAGE sql AS
  $$ SELECT file_standards_appeal(p_org::uuid, ('f9000000-0000-0000-0000-000000000' || p_case)::uuid, p_reason) $$;
GRANT EXECUTE ON FUNCTION pg_temp.act_as(text), pg_temp.appeal(int, text, text) TO authenticated;
SET LOCAL ROLE authenticated;

-- another member, and someone removed from the chapter
SELECT pg_temp.act_as('f5000000-0000-0000-0000-000000000183');
SELECT is((SELECT count(*) FROM my_standards_decisions('ff000000-0000-0000-0000-000000000181')), 0::bigint, 'a member sees no decisions about other people');
SELECT is(pg_temp.appeal(181), false, 'and cannot appeal for them');
SELECT pg_temp.act_as('f5000000-0000-0000-0000-000000000184');
SELECT is((SELECT count(*) FROM my_standards_decisions('ff000000-0000-0000-0000-000000000181')), 0::bigint, 'a removed member sees nothing');
SELECT is(pg_temp.appeal(185), false, 'and cannot appeal');

-- the member
SELECT pg_temp.act_as('f5000000-0000-0000-0000-000000000182');
SELECT is((SELECT count(*) FROM standards_cases), 0::bigint, 'the case file stays closed to the member');
SELECT results_eq($$ SELECT case_type, status, sanctions, can_appeal FROM my_standards_decisions('ff000000-0000-0000-0000-000000000181') $$,
  $$ VALUES ('conduct', 'resolved', '{Fine}'::text[], true), ('dues', 'closed', '{}'::text[], false) $$, 'they see decided cases about them, not open ones');
SELECT ok(NOT EXISTS (SELECT 1 FROM my_standards_decisions('ff000000-0000-0000-0000-000000000181') d WHERE d::text LIKE '%SECRET%'),
  'without the description or the notes');
SELECT is((SELECT count(*) FROM my_standards_decisions('ff000000-0000-0000-0000-000000000182')), 0::bigint, 'nothing shows in their other chapter');
SELECT is(pg_temp.appeal(181, p_org => 'ff000000-0000-0000-0000-000000000182'), false, 'a case cannot be appealed through another chapter');
SELECT is(pg_temp.appeal(182), false, 'an open case cannot be appealed');
SELECT is(pg_temp.appeal(183), false, 'a closed case is final');
SELECT is(pg_temp.appeal(184), false, 'nor can a case about someone else');
SELECT is(pg_temp.appeal(186), false, 'nor one that names nobody');
SELECT throws_ok($$ SELECT pg_temp.appeal(181, '   ') $$, '22023', NULL, 'an appeal needs a reason');
SELECT throws_ok($$ SELECT pg_temp.appeal(181, repeat('x', 4001)) $$, '22023', NULL, 'of a sensible length');
SELECT is(pg_temp.appeal(181), true, 'the member can appeal their own decision');
SELECT is(pg_temp.appeal(181), false, 'only once');
SELECT results_eq($$ SELECT status, appeal_notes, can_appeal FROM my_standards_decisions('ff000000-0000-0000-0000-000000000181') WHERE case_type = 'conduct' $$,
  $$ VALUES ('appealed', 'I was not there', false) $$, 'and sees that it was sent');

-- the chair: decides, and has a case of their own
SELECT pg_temp.act_as('f5000000-0000-0000-0000-000000000181');
SELECT results_eq($$ SELECT status, appeal_notes, notes FROM standards_cases WHERE id = 'f9000000-0000-0000-0000-000000000181' $$,
  $$ VALUES ('appealed', 'I was not there', 'SECRET') $$, 'the chair reads the appeal, and the notes are untouched');
SELECT results_eq($$ SELECT actor_id, actor_name, metadata FROM audit_logs WHERE action = 'standards_appeal_filed' $$,
  $$ VALUES (NULL::uuid, NULL::text, '{}'::jsonb) $$, 'the audit log records it without a name');
SELECT is(pg_temp.appeal(184), true, 'an officer can appeal a decision about them');
UPDATE standards_cases SET status = 'resolved' WHERE id = 'f9000000-0000-0000-0000-000000000184';
SELECT is((SELECT status FROM standards_cases WHERE id = 'f9000000-0000-0000-0000-000000000184'), 'appealed', 'but not decide it');

UPDATE standards_cases SET status = 'resolved' WHERE id = 'f9000000-0000-0000-0000-000000000181';
SELECT pg_temp.act_as('f5000000-0000-0000-0000-000000000182');
SELECT is(pg_temp.appeal(181), false, 'a decision upheld on appeal cannot be appealed again');
SELECT pg_temp.act_as('f5000000-0000-0000-0000-000000000181');
UPDATE standards_cases SET status = 'open', appealed_at = NULL WHERE id = 'f9000000-0000-0000-0000-000000000181';
SELECT pg_temp.act_as('f5000000-0000-0000-0000-000000000182');
SELECT results_eq($$ SELECT status, can_appeal FROM my_standards_decisions('ff000000-0000-0000-0000-000000000181') WHERE case_type = 'conduct' $$,
  $$ VALUES ('open', false) $$, 'a case reopened after an appeal still shows');
SELECT pg_temp.act_as('f5000000-0000-0000-0000-000000000181');
UPDATE standards_cases SET status = 'resolved' WHERE id = 'f9000000-0000-0000-0000-000000000181';
SELECT pg_temp.act_as('f5000000-0000-0000-0000-000000000182');
SELECT is(pg_temp.appeal(181, 'New reason'), true, 'a new decision after reopening can be');
SELECT is((SELECT appeal_notes FROM my_standards_decisions('ff000000-0000-0000-0000-000000000181') WHERE case_type = 'conduct'),
  E'I was not there\n\nNew reason', 'and the first appeal is kept');

SET LOCAL ROLE anon;
SELECT throws_ok($$ SELECT * FROM my_standards_decisions('ff000000-0000-0000-0000-000000000181') $$, '42501', NULL, 'signed-out visitors cannot call either function');
SELECT throws_ok($$ SELECT file_standards_appeal('ff000000-0000-0000-0000-000000000181', 'f9000000-0000-0000-0000-000000000181', 'x') $$, '42501', NULL, 'to read or to appeal');

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
