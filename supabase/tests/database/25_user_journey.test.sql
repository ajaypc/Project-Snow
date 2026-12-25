-- Who can read the user journey, and what the two views make of it. Run with: supabase test db
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT * FROM no_plan();

INSERT INTO auth.users (id, email) VALUES ('f5000000-0000-0000-0000-000000000251', 'a25-owner@test.local');
INSERT INTO organizations (id, name, type, invite_code, settings) VALUES ('ff000000-0000-0000-0000-000000000251', 'Journey', 'fraternity', 'A25ONE25', '{}');
INSERT INTO org_members (org_id, user_id, role, status) VALUES ('ff000000-0000-0000-0000-000000000251', 'f5000000-0000-0000-0000-000000000251', 'owner', 'active');
INSERT INTO user_journey (user_id, org_id, visit_id, at, kind, page, workflow, status, ms)
SELECT 'f5000000-0000-0000-0000-000000000251', 'ff000000-0000-0000-0000-000000000251', 'f1000000-0000-0000-0000-000000000251', now() - interval '1 hour' + n * interval '1 second', k, p, w, s, 50
  FROM (VALUES (1, 'page', '/home', NULL, NULL), (2, 'page', '/payments', NULL, NULL), (3, 'form', '/payments', NULL, NULL), (4, 'save', '/payments', 'Charge dues', 400),
               (5, 'save', '/payments', 'Charge dues', 201), (6, 'page', '/tasks', NULL, NULL), (7, 'form', '/tasks', NULL, NULL), (8, 'page', '/home', NULL, NULL)) v(n, k, p, w, s);

SELECT is((SELECT path FROM user_journeys WHERE visit_id = 'f1000000-0000-0000-0000-000000000251'),
  '/home > /payments > [Charge dues] > [Charge dues] > /tasks > /home', 'the journey is the path in order');
SELECT results_eq($$SELECT role, group_name, pages, saves, problems FROM user_journeys WHERE visit_id = 'f1000000-0000-0000-0000-000000000251'$$,
  $$VALUES ('owner', 'Journey', 4::bigint, 1::bigint, 1::bigint)$$, 'with who, where and how it went');
SELECT results_eq($$SELECT workflow, result, extract(epoch FROM ended_at - started_at)::int FROM user_workflows WHERE visit_id = 'f1000000-0000-0000-0000-000000000251' ORDER BY id$$,
  $$VALUES ('Charge dues', 'refused', 1), ('Charge dues', 'done', 2), ('A form on /tasks', 'left', 1)$$, 'each job says whether it was finished and how long it took');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"f5000000-0000-0000-0000-000000000251","role":"authenticated"}', true);
SELECT throws_ok('SELECT * FROM user_journey', '42501', NULL, 'not even an owner can read the table');
SELECT throws_ok('SELECT * FROM user_journeys', '42501', NULL, 'or the journeys');
SELECT throws_ok('SELECT * FROM user_workflows', '42501', NULL, 'or the workflows');
RESET ROLE;

DELETE FROM auth.users WHERE id = 'f5000000-0000-0000-0000-000000000251';
SELECT is((SELECT count(*) FROM user_journey WHERE visit_id = 'f1000000-0000-0000-0000-000000000251'), 0::bigint, 'deleting the login deletes its journey');

SELECT * FROM finish();
ROLLBACK;
