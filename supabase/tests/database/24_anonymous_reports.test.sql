-- An anonymous report can't hold a name, whoever writes the row. Run with: supabase test db
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT * FROM no_plan();

INSERT INTO auth.users (id, email) VALUES ('f5000000-0000-0000-0000-000000000241', 'a24-member@test.local');
INSERT INTO organizations (id, name, type, invite_code, settings) VALUES
  ('ff000000-0000-0000-0000-000000000241', 'Reports', 'fraternity', 'A24ONE24', '{}');

SELECT throws_ok($$INSERT INTO incident_reports (org_id, reported_by, is_anonymous, incident_date, description, severity, status)
  VALUES ('ff000000-0000-0000-0000-000000000241', 'f5000000-0000-0000-0000-000000000241', true, now(), 'x', 'low', 'open')$$,
  '23514', NULL, 'an anonymous report with a name is refused');
SELECT lives_ok($$INSERT INTO incident_reports (org_id, reported_by, is_anonymous, incident_date, description, severity, status)
  VALUES ('ff000000-0000-0000-0000-000000000241', NULL, true, now(), 'x', 'low', 'open')$$, 'without a name it is saved');
SELECT lives_ok($$INSERT INTO incident_reports (org_id, reported_by, is_anonymous, incident_date, description, severity, status)
  VALUES ('ff000000-0000-0000-0000-000000000241', 'f5000000-0000-0000-0000-000000000241', false, now(), 'x', 'low', 'open')$$, 'a signed report keeps its name');

SELECT * FROM finish();
ROLLBACK;
