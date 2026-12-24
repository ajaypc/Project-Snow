-- Notices about a paid-back request use words, not stored codes. Run with: supabase test db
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

SELECT * FROM finish();
ROLLBACK;
