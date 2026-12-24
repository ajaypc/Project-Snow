-- Who can put points on a task. Run with: supabase test db
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT * FROM no_plan();

INSERT INTO auth.users (id, email) VALUES
  ('f5000000-0000-0000-0000-000000000171', 'r17-president@test.local'),
  ('f5000000-0000-0000-0000-000000000172', 'r17-member@test.local');
INSERT INTO organizations (id, name, type, invite_code, settings) VALUES
  ('ff000000-0000-0000-0000-000000000171', 'Rewards one', 'fraternity', 'R17ONE23', '{}'),
  ('ff000000-0000-0000-0000-000000000172', 'Rewards two', 'fraternity', 'R17TWO23', '{}');
-- The member of chapter one runs chapter two.
INSERT INTO org_members (org_id, user_id, role, status) VALUES
  ('ff000000-0000-0000-0000-000000000171', 'f5000000-0000-0000-0000-000000000171', 'president', 'active'),
  ('ff000000-0000-0000-0000-000000000171', 'f5000000-0000-0000-0000-000000000172', 'general_member', 'active'),
  ('ff000000-0000-0000-0000-000000000172', 'f5000000-0000-0000-0000-000000000172', 'president', 'active');
INSERT INTO tasks (id, org_id, title, point_reward, assigned_to) VALUES
  ('f8000000-0000-0000-0000-000000000171', 'ff000000-0000-0000-0000-000000000171', 'Rewarded', 3, 'f5000000-0000-0000-0000-000000000172'),
  ('f8000000-0000-0000-0000-000000000172', 'ff000000-0000-0000-0000-000000000171', 'Plain', 0, 'f5000000-0000-0000-0000-000000000172');

SET LOCAL ROLE authenticated;

SELECT set_config('request.jwt.claims', '{"sub":"f5000000-0000-0000-0000-000000000172","role":"authenticated"}', true);
SELECT lives_ok($$ INSERT INTO tasks (org_id, title, created_by) VALUES ('ff000000-0000-0000-0000-000000000171', 'Mine', auth.uid()) $$,
  'a member can create a task');
SELECT throws_ok($$ INSERT INTO tasks (org_id, title, point_reward, created_by) VALUES ('ff000000-0000-0000-0000-000000000171', 'Mine', 50, auth.uid()) $$,
  '42501', NULL, 'but not one that pays points');
SELECT throws_ok($$ UPDATE tasks SET point_reward = 50 WHERE id = 'f8000000-0000-0000-0000-000000000172' $$,
  '42501', NULL, 'or add points to one later');
SELECT throws_ok($$ UPDATE tasks SET point_reward_recipient = 'assignees' WHERE id = 'f8000000-0000-0000-0000-000000000171' $$,
  '42501', NULL, 'or change who gets them');
SELECT lives_ok($$ UPDATE tasks SET status = 'done', title = 'Rewarded!' WHERE id = 'f8000000-0000-0000-0000-000000000171' $$,
  'a member can still edit and finish a rewarded task');
SELECT is((SELECT title FROM tasks WHERE id = 'f8000000-0000-0000-0000-000000000171'), 'Rewarded!', 'and the edit is saved');

SELECT lives_ok($$ INSERT INTO tasks (id, org_id, title, point_reward, created_by) VALUES
  ('f8000000-0000-0000-0000-000000000173', 'ff000000-0000-0000-0000-000000000172', 'Elsewhere', 50, auth.uid()) $$,
  'they can set a reward in the chapter they run');
SELECT throws_ok($$ UPDATE tasks SET org_id = 'ff000000-0000-0000-0000-000000000171' WHERE id = 'f8000000-0000-0000-0000-000000000173' $$,
  '42501', NULL, 'but not move it into a chapter they do not');

SELECT set_config('request.jwt.claims', '{"sub":"f5000000-0000-0000-0000-000000000171","role":"authenticated"}', true);
SELECT lives_ok($$ INSERT INTO tasks (org_id, title, point_reward, created_by) VALUES ('ff000000-0000-0000-0000-000000000171', 'Official', 5, auth.uid()) $$,
  'the president can set a reward');
SELECT results_eq($$ WITH w AS (UPDATE tasks SET point_reward = 10 WHERE id = 'f8000000-0000-0000-0000-000000000172' RETURNING 1) SELECT count(*) FROM w $$,
  ARRAY[1::bigint], 'and change one');

RESET ROLE;
SELECT set_config('request.jwt.claims', '', true);
SELECT lives_ok($$ INSERT INTO tasks (org_id, title, point_reward) VALUES ('ff000000-0000-0000-0000-000000000171', 'Job', 5) $$,
  'server jobs are not limited');

SELECT * FROM finish();
ROLLBACK;
