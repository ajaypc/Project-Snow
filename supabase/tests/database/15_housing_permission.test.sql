-- Housing follows manage_housing. Run with: supabase test db
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT * FROM no_plan();

INSERT INTO auth.users (id, email) VALUES
  ('f5000000-0000-0000-0000-000000000001', 'h15-president@test.local'),
  ('f5000000-0000-0000-0000-000000000002', 'h15-house-manager@test.local'),
  ('f5000000-0000-0000-0000-000000000003', 'h15-member@test.local'),
  ('f5000000-0000-0000-0000-000000000004', 'h15-secretary@test.local'),
  ('f5000000-0000-0000-0000-000000000005', 'h15-treasurer@test.local');
INSERT INTO organizations (id, name, type, invite_code, settings) VALUES
  ('ff000000-0000-0000-0000-000000000001', 'Housing one', 'fraternity', 'H15ONE23', '{}'),
  ('ff000000-0000-0000-0000-000000000002', 'Housing two', 'fraternity', 'H15TWO23', '{}');
INSERT INTO org_members (org_id, user_id, role, status) VALUES
  ('ff000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000001', 'president', 'active'),
  ('ff000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000002', 'general_member', 'active'),
  ('ff000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000003', 'general_member', 'active'),
  ('ff000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000004', 'secretary', 'active'),
  ('ff000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000005', 'treasurer', 'active');
INSERT INTO member_profiles (id, org_id, user_id, full_name, email) VALUES
  ('f2000000-0000-0000-0000-000000000003', 'ff000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000003', 'Member', 'h15-member@test.local');
-- Every chapter starts with a House Manager seat that carries manage_housing.
INSERT INTO org_position_holders (org_id, position_id, user_id)
  SELECT org_id, id, 'f5000000-0000-0000-0000-000000000002' FROM org_positions
  WHERE org_id = 'ff000000-0000-0000-0000-000000000001' AND key = 'house_manager';

INSERT INTO housing_rooms (id, org_id, room_number, capacity) VALUES
  ('f1000000-0000-0000-0000-000000000001', 'ff000000-0000-0000-0000-000000000001', '1', 4),
  ('f1000000-0000-0000-0000-000000000009', 'ff000000-0000-0000-0000-000000000002', '9', 4);
INSERT INTO housing_contacts (id, org_id, name) VALUES
  ('f3000000-0000-0000-0000-000000000001', 'ff000000-0000-0000-0000-000000000001', 'Plumber');
INSERT INTO maintenance_requests (id, org_id, submitted_by, description, status) VALUES
  ('f4000000-0000-0000-0000-000000000001', 'ff000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000003', 'Leaky sink', 'open');

SET LOCAL ROLE authenticated;

-- House Manager: a general member whose seat carries manage_housing
SELECT set_config('request.jwt.claims', '{"sub":"f5000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
SELECT lives_ok($$ INSERT INTO housing_contacts (org_id, name) VALUES ('ff000000-0000-0000-0000-000000000001', 'Landlord') $$,
  'House Manager can add a contact');
SELECT results_eq($$ WITH w AS (UPDATE housing_contacts SET phone = '1' WHERE id = 'f3000000-0000-0000-0000-000000000001' RETURNING 1) SELECT count(*) FROM w $$,
  ARRAY[1::bigint], 'House Manager can edit a contact');
SELECT lives_ok($$ INSERT INTO housing_assignments (id, room_id, member_id, move_in) VALUES
  ('f6000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', 'f2000000-0000-0000-0000-000000000003', '2027-01-01') $$,
  'House Manager can assign a room');
SELECT results_eq($$ WITH w AS (UPDATE housing_assignments SET move_out = '2027-05-01' WHERE id = 'f6000000-0000-0000-0000-000000000001' RETURNING 1) SELECT count(*) FROM w $$,
  ARRAY[1::bigint], 'House Manager can change an assignment');
SELECT is((SELECT count(*) FROM maintenance_requests), 1::bigint, 'House Manager sees every maintenance request');
SELECT results_eq($$ WITH w AS (UPDATE maintenance_requests SET status = 'in_progress' WHERE id = 'f4000000-0000-0000-0000-000000000001' RETURNING 1) SELECT count(*) FROM w $$,
  ARRAY[1::bigint], 'House Manager can move a maintenance request');
SELECT throws_ok($$ INSERT INTO housing_contacts (org_id, name) VALUES ('ff000000-0000-0000-0000-000000000002', 'Elsewhere') $$,
  '42501', NULL, 'the seat does not reach another chapter');
SELECT throws_ok($$ UPDATE housing_rooms SET org_id = 'ff000000-0000-0000-0000-000000000002' WHERE id = 'f1000000-0000-0000-0000-000000000001' $$,
  '42501', NULL, 'a room cannot be moved to another chapter');
SELECT results_eq($$ WITH w AS (DELETE FROM housing_assignments WHERE id = 'f6000000-0000-0000-0000-000000000001' RETURNING 1) SELECT count(*) FROM w $$,
  ARRAY[1::bigint], 'House Manager can remove an assignment');
SELECT results_eq($$ WITH w AS (DELETE FROM housing_contacts WHERE id = 'f3000000-0000-0000-0000-000000000001' RETURNING 1) SELECT count(*) FROM w $$,
  ARRAY[1::bigint], 'House Manager can delete a contact');
SELECT results_eq($$ WITH w AS (DELETE FROM housing_rooms WHERE id = 'f1000000-0000-0000-0000-000000000001' RETURNING 1) SELECT count(*) FROM w $$,
  ARRAY[1::bigint], 'House Manager can delete a room');

-- Treasurer: holds manage_housing through the role
SELECT set_config('request.jwt.claims', '{"sub":"f5000000-0000-0000-0000-000000000005","role":"authenticated"}', true);
SELECT lives_ok($$ INSERT INTO housing_rooms (id, org_id, room_number) VALUES ('f1000000-0000-0000-0000-000000000002', 'ff000000-0000-0000-0000-000000000001', '2') $$,
  'Treasurer can add a room');

-- Secretary: an officer without manage_housing
SELECT set_config('request.jwt.claims', '{"sub":"f5000000-0000-0000-0000-000000000004","role":"authenticated"}', true);
SELECT throws_ok($$ INSERT INTO housing_rooms (org_id, room_number) VALUES ('ff000000-0000-0000-0000-000000000001', '3') $$,
  '42501', NULL, 'Secretary cannot add a room');
SELECT throws_ok($$ INSERT INTO housing_contacts (org_id, name) VALUES ('ff000000-0000-0000-0000-000000000001', 'Nope') $$,
  '42501', NULL, 'Secretary cannot add a contact');
SELECT results_eq($$ WITH w AS (UPDATE maintenance_requests SET priority = 'high' WHERE id = 'f4000000-0000-0000-0000-000000000001' RETURNING 1) SELECT count(*) FROM w $$,
  ARRAY[1::bigint], 'any officer can still update a maintenance request');

-- General member: reads, but changes nothing
SELECT set_config('request.jwt.claims', '{"sub":"f5000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
SELECT is((SELECT count(*) FROM housing_contacts), 1::bigint, 'a member still sees contacts');
SELECT throws_ok($$ INSERT INTO housing_contacts (org_id, name) VALUES ('ff000000-0000-0000-0000-000000000001', 'Nope') $$,
  '42501', NULL, 'a member cannot add a contact');
SELECT results_eq($$ WITH w AS (DELETE FROM housing_rooms RETURNING 1) SELECT count(*) FROM w $$,
  ARRAY[0::bigint], 'a member cannot delete a room');

-- A suspended House Manager loses the seat's access
RESET ROLE;
UPDATE org_members SET status = 'suspended' WHERE user_id = 'f5000000-0000-0000-0000-000000000002';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"f5000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
SELECT throws_ok($$ INSERT INTO housing_contacts (org_id, name) VALUES ('ff000000-0000-0000-0000-000000000001', 'Nope') $$,
  '42501', NULL, 'a suspended House Manager cannot add a contact');

SELECT * FROM finish();
ROLLBACK;
