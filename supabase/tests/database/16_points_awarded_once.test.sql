-- One award per person per event or task, and one per request. Run with: supabase test db
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT * FROM no_plan();

INSERT INTO organizations (id, name, type, invite_code, settings) VALUES
  ('ff000000-0000-0000-0000-000000000016', 'Points', 'fraternity', 'P16ONE23', '{}');
INSERT INTO member_profiles (id, org_id, full_name, email) VALUES
  ('f2000000-0000-0000-0000-000000000161', 'ff000000-0000-0000-0000-000000000016', 'Ann', 'p16-a@test.local'),
  ('f2000000-0000-0000-0000-000000000162', 'ff000000-0000-0000-0000-000000000016', 'Bo', 'p16-b@test.local');
INSERT INTO events (id, org_id, title, type, starts_at) VALUES
  ('f7000000-0000-0000-0000-000000000161', 'ff000000-0000-0000-0000-000000000016', 'One', 'chapter_meeting', '2027-01-01'),
  ('f7000000-0000-0000-0000-000000000162', 'ff000000-0000-0000-0000-000000000016', 'Two', 'chapter_meeting', '2027-01-08');
INSERT INTO tasks (id, org_id, title) VALUES
  ('f8000000-0000-0000-0000-000000000161', 'ff000000-0000-0000-0000-000000000016', 'Weekly clean'),
  ('f8000000-0000-0000-0000-000000000162', 'ff000000-0000-0000-0000-000000000016', 'Weekly clean');
INSERT INTO point_requests (id, org_id, member_id, points_requested, reason) VALUES
  ('f9000000-0000-0000-0000-000000000161', 'ff000000-0000-0000-0000-000000000016', 'f2000000-0000-0000-0000-000000000161', 5, 'Helped');

CREATE FUNCTION pg_temp.give(who text, link text DEFAULT NULL, target text DEFAULT NULL, kind text DEFAULT 'earned') RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('INSERT INTO member_point_entries (org_id, member_id, points, entry_type%s) VALUES (%L, %L, 2, %L%s)',
    coalesce(', ' || link, ''), 'ff000000-0000-0000-0000-000000000016', 'f2000000-0000-0000-0000-000000000' || who, kind, coalesce(', ' || quote_literal(target), ''));
END $$;

SELECT lives_ok($$ SELECT pg_temp.give('161', 'event_id', 'f7000000-0000-0000-0000-000000000161') $$, 'first award for an event');
SELECT throws_ok($$ SELECT pg_temp.give('161', 'event_id', 'f7000000-0000-0000-0000-000000000161') $$, '23505', NULL, 'not a second for the same event');
SELECT lives_ok($$ SELECT pg_temp.give('162', 'event_id', 'f7000000-0000-0000-0000-000000000161') $$, 'someone else can earn it too');
SELECT lives_ok($$ SELECT pg_temp.give('161', 'event_id', 'f7000000-0000-0000-0000-000000000162') $$, 'and the same person at another event');
SELECT lives_ok($$ SELECT pg_temp.give('161', 'event_id', 'f7000000-0000-0000-0000-000000000161', 'deduction') $$, 'a deduction for that event is still allowed');

SELECT lives_ok($$ SELECT pg_temp.give('161', 'task_id', 'f8000000-0000-0000-0000-000000000161') $$, 'first award for a task');
SELECT throws_ok($$ SELECT pg_temp.give('161', 'task_id', 'f8000000-0000-0000-0000-000000000161') $$, '23505', NULL, 'not a second for the same task');
SELECT lives_ok($$ SELECT pg_temp.give('162', 'task_id', 'f8000000-0000-0000-0000-000000000161') $$, 'each assignee can be rewarded');
SELECT lives_ok($$ SELECT pg_temp.give('161', 'task_id', 'f8000000-0000-0000-0000-000000000162') $$, 'and next week''s copy pays again');

SELECT lives_ok($$ SELECT pg_temp.give('161', 'request_id', 'f9000000-0000-0000-0000-000000000161') $$, 'first award for a request');
SELECT throws_ok($$ SELECT pg_temp.give('161', 'request_id', 'f9000000-0000-0000-0000-000000000161') $$, '23505', NULL, 'not a second for the same request');

SELECT lives_ok($$ SELECT pg_temp.give('161'), pg_temp.give('161') $$, 'points added by hand are not limited');
SELECT lives_ok($$ DELETE FROM tasks WHERE title = 'Weekly clean' $$, 'tasks with rewards can be deleted');
SELECT is((SELECT count(*) FROM member_point_entries WHERE org_id = 'ff000000-0000-0000-0000-000000000016'), 10::bigint, 'and the points stay');

SELECT * FROM finish();
ROLLBACK;
