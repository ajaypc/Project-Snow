-- The database asks for the permission the page asks for, not "any officer"
-- (migration 228).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT * FROM no_plan();

-- Nothing may go back to letting any officer write. These are meant to:
-- comments are moderated by officers, binders are the officers' own, and any
-- officer can move a repair request along (migration 221).
SELECT is(array_agg(DISTINCT tablename::text ORDER BY tablename::text), ARRAY['event_comments', 'maintenance_requests', 'photo_comments', 'transition_binders'],
  'only these tables let any officer write')
FROM pg_policies WHERE schemaname = 'public' AND permissive = 'PERMISSIVE' AND cmd <> 'SELECT'
  AND coalesce(qual, '') || coalesce(with_check, '') LIKE '%is_org_officer%';

CREATE FUNCTION pg_temp.u(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('a1000000-0000-0000-0000-0000000022' || lpad(n::text, 2, '0'))::uuid $$;
CREATE FUNCTION pg_temp.m(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('a2000000-0000-0000-0000-0000000022' || lpad(n::text, 2, '0'))::uuid $$;
CREATE FUNCTION pg_temp.x(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('a9000000-0000-0000-0000-0000000022' || lpad(n::text, 2, '0'))::uuid $$;
CREATE FUNCTION pg_temp.org(n int DEFAULT 1) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('aa000000-0000-0000-0000-00000000022' || n)::uuid $$;
CREATE FUNCTION pg_temp.act_as(n int) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true) $$;
CREATE FUNCTION pg_temp.try(q text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE n int; BEGIN EXECUTE q; GET DIAGNOSTICS n = ROW_COUNT; RETURN CASE WHEN n = 0 THEN 'refused' ELSE 'ok' END;
EXCEPTION WHEN insufficient_privilege THEN RETURN 'refused'; END $$;
-- Which people a statement works for, tried as each and undone.
CREATE FUNCTION pg_temp.who(q text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r record; v text := ''; t text; BEGIN
  FOR r IN SELECT * FROM (VALUES (1, 'president'), (2, 'treasurer'), (3, 'recruitment'), (4, 'social'), (5, 'coach'), (6, 'travel'), (7, 'member'), (8, 'seat')) p(n, label) LOOP
    PERFORM pg_temp.act_as(r.n);
    BEGIN
      t := pg_temp.try(q);
      RAISE EXCEPTION 'undo' USING ERRCODE = 'P9999';
    EXCEPTION WHEN SQLSTATE 'P9999' THEN NULL; END;
    IF t = 'ok' THEN v := v || ' ' || r.label; END IF;
  END LOOP;
  RETURN trim(v);
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.u(int), pg_temp.m(int), pg_temp.x(int), pg_temp.org(int), pg_temp.act_as(int), pg_temp.try(text), pg_temp.who(text) TO authenticated;

INSERT INTO auth.users (id, email) SELECT pg_temp.u(n), 'a22-' || n || '@test.local' FROM generate_series(1, 9) n;
INSERT INTO organizations (id, name, type, invite_code) VALUES (pg_temp.org(1), 'Exact', 'fraternity', 'A22ONE22'), (pg_temp.org(2), 'Other', 'sorority', 'A22TWO22');
INSERT INTO org_members (org_id, user_id, role, status) SELECT pg_temp.org(o), pg_temp.u(n), r, 'active' FROM (VALUES (1, 1, 'president'), (1, 2, 'treasurer'), (1, 3, 'recruitment_chair'),
  (1, 4, 'social_chair'), (1, 5, 'coach'), (1, 6, 'travel_coordinator'), (1, 7, 'general_member'), (1, 8, 'general_member'), (2, 9, 'president')) v(o, n, r);
INSERT INTO member_profiles (id, org_id, user_id, full_name, email, role, membership_status) SELECT pg_temp.m(n), pg_temp.org(), pg_temp.u(n), 'Person ' || n, 'a22-' || n || '@test.local', 'general_member', 'active' FROM generate_series(1, 8) n;
-- Person 8 has no officer role, only a seat that carries four permissions.
INSERT INTO org_positions (id, org_id, key, title) VALUES (pg_temp.x(50), pg_temp.org(), 'a22_helper', 'Helper');
INSERT INTO position_permissions (position_id, permission) SELECT pg_temp.x(50), p FROM unnest(ARRAY['manage_vendors', 'manage_recruitment', 'manage_equipment', 'scan_tickets']) p;
INSERT INTO org_position_holders (position_id, org_id, user_id) VALUES (pg_temp.x(50), pg_temp.org(), pg_temp.u(8));

INSERT INTO events (id, org_id, title, starts_at, status) VALUES (pg_temp.x(1), pg_temp.org(), 'Mixer', now() + interval '1 day', 'upcoming');
INSERT INTO pnm_leads (id, org_id, full_name) VALUES (pg_temp.x(1), pg_temp.org(), 'Recruit');
INSERT INTO vendors (id, org_id, name, category) VALUES (pg_temp.x(1), pg_temp.org(), 'DJ', 'Music');
INSERT INTO documents (id, org_id, title, category, storage_path, is_private) VALUES (pg_temp.x(1), pg_temp.org(), 'Bylaws', 'General', pg_temp.org() || '/open.pdf', false), (pg_temp.x(2), pg_temp.org(), 'Private', 'General', pg_temp.org() || '/secret.pdf', true);
INSERT INTO sports_equipment (id, org_id, item_name) VALUES (pg_temp.x(1), pg_temp.org(), 'Ball');
INSERT INTO sports_travel_trips (id, org_id, title, departure_date, return_date) VALUES (pg_temp.x(1), pg_temp.org(), 'Away game', current_date + 7, current_date + 8);
INSERT INTO interchapter_proposals (id, proposing_org_id, target_org_id, event_name) VALUES (pg_temp.x(1), pg_temp.org(1), pg_temp.org(2), 'Joint');
INSERT INTO storage.objects (bucket_id, name) VALUES ('documents', pg_temp.org() || '/open.pdf'), ('documents', pg_temp.org() || '/secret.pdf'), ('receipts', pg_temp.org() || '/receipt.pdf');

SET LOCAL ROLE authenticated;

SELECT is(pg_temp.who(q), expected, label) FROM (VALUES
  ('changes a vendor', 'UPDATE vendors SET notes = ''x'' WHERE id = pg_temp.x(1)', 'president recruitment social coach seat'),
  ('changes a recruit', 'UPDATE pnm_leads SET notes = ''x'' WHERE id = pg_temp.x(1)', 'president recruitment seat'),
  ('sees a recruit', 'SELECT 1 FROM pnm_leads WHERE id = pg_temp.x(1)', 'president recruitment social coach seat'),
  ('invites a recruit to an event', 'INSERT INTO event_pnm_invites (org_id, event_id, pnm_id) VALUES (pg_temp.org(), pg_temp.x(1), pg_temp.x(1))', 'president recruitment social coach seat'),
  ('creates an event', 'INSERT INTO events (org_id, title, starts_at) VALUES (pg_temp.org(), ''New'', now())', 'president recruitment social coach'),
  ('deletes an event', 'DELETE FROM events WHERE id = pg_temp.x(1)', 'president recruitment social coach'),
  ('changes a document', 'UPDATE documents SET title = ''x'' WHERE id = pg_temp.x(1)', 'president treasurer'),
  ('changes equipment', 'UPDATE sports_equipment SET item_name = ''x'' WHERE id = pg_temp.x(1)', 'president seat'),
  ('changes a team trip', 'UPDATE sports_travel_trips SET title = ''x'' WHERE id = pg_temp.x(1)', 'president travel'),
  ('changes someone''s roster entry', 'UPDATE member_profiles SET preferred_name = ''x'' WHERE id = pg_temp.m(7)', 'president coach member'),
  ('gives points', 'INSERT INTO member_point_entries (org_id, member_id, points, reason) VALUES (pg_temp.org(), pg_temp.m(7), 5, ''x'')', 'president recruitment social coach'),
  ('adds a walk-in at the door', 'INSERT INTO event_rsvps (event_id, guest_name, status, checked_in) VALUES (pg_temp.x(1), ''Guest'', ''going'', true)', 'president recruitment social coach seat')
) v(label, q, expected);

-- the officer's own profile
SELECT pg_temp.act_as(2);
SELECT is(pg_temp.try($$ UPDATE member_profiles SET preferred_name = 'Tre' WHERE id = pg_temp.m(2) $$), 'ok', 'an officer edits their own profile');
SELECT is(pg_temp.try($$ UPDATE member_profiles SET payment_status = 'paid' WHERE id = pg_temp.m(2) $$), 'refused', 'but not the fields officers keep about them');

-- files follow their record
SELECT is((SELECT count(*) FROM storage.objects WHERE name LIKE pg_temp.org() || '%'), 3::bigint, 'an officer opens every file');
SELECT pg_temp.act_as(7);
SELECT is((SELECT array_agg(name) FROM storage.objects WHERE name LIKE pg_temp.org() || '%'), ARRAY[pg_temp.org() || '/open.pdf'], 'a member opens shared documents, not private ones or receipts');

-- event proposals
SELECT pg_temp.act_as(1);
SELECT is(pg_temp.try($$ UPDATE interchapter_proposals SET status = 'accepted' WHERE id = pg_temp.x(1) $$), 'refused', 'a chapter does not accept its own proposal');
SELECT pg_temp.act_as(9);
SELECT is(pg_temp.try($$ UPDATE interchapter_proposals SET status = 'accepted' WHERE id = pg_temp.x(1) $$), 'ok', 'the chapter it was sent to does');

SELECT * FROM finish();
ROLLBACK;
