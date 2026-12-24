-- Notices about a paid-back request reach the people who can approve it, in words and not stored codes. Run with: supabase test db
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT * FROM no_plan();

INSERT INTO auth.users (id, email) VALUES ('f5000000-0000-0000-0000-000000000231', 'a23-member@test.local');
INSERT INTO organizations (id, name, type, invite_code, settings) VALUES
  ('ff000000-0000-0000-0000-000000000231', 'Notices', 'fraternity', 'A23ONE23', '{}');
INSERT INTO org_members (org_id, user_id, role, status) VALUES
  ('ff000000-0000-0000-0000-000000000231', 'f5000000-0000-0000-0000-000000000231', 'general_member', 'active');
INSERT INTO reimbursements (id, org_id, submitted_by, amount, category, description, status) VALUES
  ('f9000000-0000-0000-0000-000000000231', 'ff000000-0000-0000-0000-000000000231', 'f5000000-0000-0000-0000-000000000231', 42.5, 'Other', 'Snacks', 'submitted'),
  ('f9000000-0000-0000-0000-000000000232', 'ff000000-0000-0000-0000-000000000231', 'f5000000-0000-0000-0000-000000000231', 10, 'Other', 'Tape', 'submitted');

UPDATE reimbursements SET status = 'needs_info' WHERE id = 'f9000000-0000-0000-0000-000000000231';
UPDATE reimbursements SET status = 'rejected' WHERE id = 'f9000000-0000-0000-0000-000000000232';

SELECT is((SELECT count(*) FROM notifications WHERE user_id = 'f5000000-0000-0000-0000-000000000231' AND title = 'Reimbursement needs more information'
  AND body = 'Your reimbursement request for $42.50 needs more information. Open it to see what is missing.'), 1::bigint, 'a request sent back says it needs more information');
SELECT is((SELECT body FROM notifications WHERE user_id = 'f5000000-0000-0000-0000-000000000231' AND title = 'Reimbursement rejected'),
  'Your reimbursement request for $10.00 was rejected.', 'the other notices read as before');
SELECT is((SELECT count(*) FROM notifications WHERE user_id = 'f5000000-0000-0000-0000-000000000231' AND title || body LIKE '%\_%'), 0::bigint, 'no notice shows a stored code');

-- who hears about a new request
INSERT INTO auth.users (id, email) SELECT ('f5000000-0000-0000-0000-0000000023' || n)::uuid, 'a23-' || n || '@test.local' FROM generate_series(40, 47) n;
INSERT INTO org_members (org_id, user_id, role, status) VALUES
  ('ff000000-0000-0000-0000-000000000231', 'f5000000-0000-0000-0000-000000002340', 'owner', 'active'),
  ('ff000000-0000-0000-0000-000000000231', 'f5000000-0000-0000-0000-000000002341', 'president', 'active'),
  ('ff000000-0000-0000-0000-000000000231', 'f5000000-0000-0000-0000-000000002342', 'vice_president', 'active'),
  ('ff000000-0000-0000-0000-000000000231', 'f5000000-0000-0000-0000-000000002343', 'treasurer', 'active'),
  ('ff000000-0000-0000-0000-000000000231', 'f5000000-0000-0000-0000-000000002344', 'social_chair', 'active'),
  ('ff000000-0000-0000-0000-000000000231', 'f5000000-0000-0000-0000-000000002345', 'secretary', 'active'),
  ('ff000000-0000-0000-0000-000000000231', 'f5000000-0000-0000-0000-000000002346', 'advisor', 'active'),
  ('ff000000-0000-0000-0000-000000000231', 'f5000000-0000-0000-0000-000000002347', 'treasurer', 'suspended');
CREATE FUNCTION pg_temp.told(p_words text) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(m.role::text, ', ' ORDER BY m.role::text) FROM notifications n
  JOIN org_members m ON m.user_id = n.user_id AND m.org_id = n.org_id
  WHERE n.org_id = 'ff000000-0000-0000-0000-000000000231' AND n.title = 'New reimbursement request' AND n.body LIKE p_words $$;
INSERT INTO reimbursements (org_id, submitted_by, submitted_by_name, amount, category, description, status) VALUES
  ('ff000000-0000-0000-0000-000000000231', 'f5000000-0000-0000-0000-000000000231', 'Member', 5, 'Other', 'Pens', 'submitted'),
  ('ff000000-0000-0000-0000-000000000231', 'f5000000-0000-0000-0000-000000002343', 'Treasurer', 6, 'Other', 'Paper', 'submitted');
SELECT is(pg_temp.told('Member requested $5.00%'), 'owner, president, treasurer, vice_president', 'only the people who can approve it hear about a new request');
SELECT is(pg_temp.told('Treasurer requested $6.00%'), 'owner, president, vice_president', 'and not the person who asked');

SELECT * FROM finish();
ROLLBACK;
