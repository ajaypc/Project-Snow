-- Role catalog (migration 220). Run with: supabase test db
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT * FROM no_plan();

INSERT INTO auth.users (id, email) VALUES
  ('e0000000-0000-0000-0000-000000000001', 'owner-e@test.local'),
  ('e0000000-0000-0000-0000-000000000002', 'typo-e@test.local');
INSERT INTO organizations (id, name, type, invite_code, join_slug) VALUES
  ('eeeeeeee-0000-0000-0000-000000000000', 'Epsilon', 'fraternity', 'EPSILON1', 'epsilonslug');

SELECT is((SELECT count(*) FROM public.roles), 27::bigint, 'the catalog lists all 27 roles');

SELECT lives_ok($$INSERT INTO org_members (org_id, user_id, role, status) VALUES ('eeeeeeee-0000-0000-0000-000000000000', 'e0000000-0000-0000-0000-000000000001', 'treasurer', 'active')$$,
  'a membership with a real role is saved');
SELECT throws_ok($$INSERT INTO org_members (org_id, user_id, role, status) VALUES ('eeeeeeee-0000-0000-0000-000000000000', 'e0000000-0000-0000-0000-000000000002', 'tresurer', 'active')$$,
  '23503', NULL, 'a misspelled role is refused');
SELECT throws_ok($$UPDATE org_members SET role = 'banana' WHERE user_id = 'e0000000-0000-0000-0000-000000000001'$$,
  '23503', NULL, 'changing a role to an unknown one is refused');
SELECT throws_ok($$INSERT INTO role_permissions (role, permission) VALUES ('tresurer', 'view_roster')$$,
  '23503', NULL, 'the role map cannot name an unknown role');

SELECT is((SELECT count(*) FROM role_permissions rp WHERE NOT EXISTS (SELECT 1 FROM roles r WHERE r.key = rp.role)), 0::bigint,
  'every role in the role map is in the catalog');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"e0000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
SELECT is((SELECT label FROM public.roles WHERE key = 'treasurer'), 'Treasurer', 'a signed-in user can read role labels');
SELECT throws_ok($$INSERT INTO public.roles (key, label) VALUES ('king', 'King')$$,
  '42501', NULL, 'a signed-in user cannot add a role');

SELECT * FROM finish();
ROLLBACK;
