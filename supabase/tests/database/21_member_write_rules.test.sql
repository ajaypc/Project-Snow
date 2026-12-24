-- What an ordinary member may write: their own records, and nothing that is
-- an officer's job (migration 227).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT * FROM no_plan();

CREATE FUNCTION pg_temp.u(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('a1000000-0000-0000-0000-0000000021' || lpad(n::text, 2, '0'))::uuid $$;
CREATE FUNCTION pg_temp.m(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('a2000000-0000-0000-0000-0000000021' || lpad(n::text, 2, '0'))::uuid $$;
CREATE FUNCTION pg_temp.x(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('a9000000-0000-0000-0000-0000000021' || lpad(n::text, 2, '0'))::uuid $$;
CREATE FUNCTION pg_temp.org(n int DEFAULT 1) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('aa000000-0000-0000-0000-00000000021' || n)::uuid $$;
CREATE FUNCTION pg_temp.act_as(n int) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true) $$;
-- 'ok N' with the number of rows written, or 'refused'
CREATE FUNCTION pg_temp.try(q text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE n int; BEGIN EXECUTE q; GET DIAGNOSTICS n = ROW_COUNT; RETURN CASE WHEN n = 0 THEN 'refused' ELSE 'ok ' || n END;
EXCEPTION WHEN insufficient_privilege THEN RETURN 'refused'; END $$;
GRANT EXECUTE ON FUNCTION pg_temp.u(int), pg_temp.m(int), pg_temp.x(int), pg_temp.org(int), pg_temp.act_as(int), pg_temp.try(text) TO authenticated;

-- 1 and 2 members, 3 secretary, 4 president, 5 social chair, 6 runs the other chapter, 7 its member
INSERT INTO auth.users (id, email) SELECT pg_temp.u(n), 'a21-' || n || '@test.local' FROM generate_series(1, 7) n;
INSERT INTO organizations (id, name, type, invite_code, settings) VALUES
  (pg_temp.org(1), 'Writes', 'fraternity', 'A21ONE21', '{}'), (pg_temp.org(2), 'Other', 'sorority', 'A21TWO21', '{}'), (pg_temp.org(3), 'Stranger', 'sorority', 'A21THR21', '{}');
INSERT INTO org_members (org_id, user_id, role, status) SELECT pg_temp.org(o), pg_temp.u(n), r, 'active' FROM (VALUES
  (1, 1, 'general_member'), (1, 2, 'general_member'), (1, 3, 'secretary'), (1, 4, 'president'), (1, 5, 'social_chair'), (2, 6, 'president'), (2, 7, 'general_member')) v(o, n, r);
INSERT INTO member_profiles (id, org_id, user_id, full_name, email) SELECT pg_temp.m(n), pg_temp.org(CASE WHEN n > 5 THEN 2 ELSE 1 END), pg_temp.u(n), 'Person ' || n, 'a21-' || n || '@test.local' FROM generate_series(1, 7) n;

INSERT INTO coaching_notes (id, org_id, note_type, content) VALUES (pg_temp.x(1), pg_temp.org(), 'practice', 'Run');
INSERT INTO governance_meetings (id, org_id, title) VALUES (pg_temp.x(1), pg_temp.org(), 'Chapter');
INSERT INTO sports_game_results (id, org_id, opponent, played_at, score_us, score_them) VALUES (pg_temp.x(1), pg_temp.org(), 'Rivals', current_date, 1, 0);
INSERT INTO tournament_brackets (id, org_id, title, bracket_data) VALUES (pg_temp.x(1), pg_temp.org(), 'Cup', '{}');
INSERT INTO transition_binders (id, org_id, role, budget_notes) VALUES (pg_temp.x(1), pg_temp.org(), 'treasurer', 'Private');
INSERT INTO club_elections (id, org_id, title, position, status) VALUES (pg_temp.x(1), pg_temp.org(), 'President', 'president', 'open'), (pg_temp.x(2), pg_temp.org(), 'Old', 'president', 'closed');
INSERT INTO club_election_candidates (id, org_id, election_id, display_name) VALUES (pg_temp.x(11), pg_temp.org(), pg_temp.x(1), 'Ann'), (pg_temp.x(12), pg_temp.org(), pg_temp.x(1), 'Bo'), (pg_temp.x(21), pg_temp.org(), pg_temp.x(2), 'Cy');
INSERT INTO club_election_votes (org_id, election_id, voter_user_id, candidate_id) VALUES (pg_temp.org(), pg_temp.x(1), pg_temp.u(2), pg_temp.x(11)), (pg_temp.org(), pg_temp.x(2), pg_temp.u(2), pg_temp.x(21));
INSERT INTO forms (id, org_id, title, type, fields) VALUES (pg_temp.x(1), pg_temp.org(), 'Survey', 'custom', '[]');
INSERT INTO greek_travel_trips (id, org_id, name, start_date, end_date) VALUES (pg_temp.x(1), pg_temp.org(), 'Formal', current_date + 30, current_date + 31);
INSERT INTO tasks (id, org_id, title, created_by, assigned_to) VALUES (pg_temp.x(1), pg_temp.org(), 'Mine', pg_temp.u(1), NULL), (pg_temp.x(2), pg_temp.org(), 'Theirs', pg_temp.u(4), pg_temp.u(1)), (pg_temp.x(3), pg_temp.org(), 'Not mine', pg_temp.u(4), pg_temp.u(2));
INSERT INTO task_comments (id, task_id, author_id, body) VALUES (pg_temp.x(1), pg_temp.x(1), pg_temp.u(2), 'Hello');
INSERT INTO interchapter_proposals (id, proposing_org_id, target_org_id, event_name, status) VALUES (pg_temp.x(1), pg_temp.org(1), pg_temp.org(2), 'Mixer', 'accepted'), (pg_temp.x(2), pg_temp.org(1), pg_temp.org(2), 'Not yet', 'pending');

SET LOCAL ROLE authenticated;

-- officers' records
SELECT pg_temp.act_as(1);
SELECT is(array_agg(pg_temp.try(format(q, t)) ORDER BY t, q), array_fill('refused'::text, ARRAY[10]), 'a member changes and deletes no coaching notes, minutes, results, brackets or binders')
FROM unnest(ARRAY['coaching_notes', 'governance_meetings', 'sports_game_results', 'tournament_brackets', 'transition_binders']) t,
  unnest(ARRAY['UPDATE %I SET org_id = org_id WHERE id = pg_temp.x(1)', 'DELETE FROM %I WHERE id = pg_temp.x(1)']) q;
SELECT is((SELECT count(*) FROM coaching_notes) + (SELECT count(*) FROM governance_meetings), 2::bigint, 'but reads the notes and minutes');
SELECT is((SELECT count(*) FROM transition_binders), 0::bigint, 'and not the handover binder');
SELECT pg_temp.act_as(3);
SELECT is(pg_temp.try($$ UPDATE governance_meetings SET minutes = 'Done' WHERE id = pg_temp.x(1) $$), 'ok 1', 'the secretary writes the minutes');
SELECT is(pg_temp.try($$ INSERT INTO coaching_notes (org_id, note_type, content) VALUES (pg_temp.org(), 'goal', 'Win') $$), 'ok 1', 'a roster editor adds a coaching note');
SELECT is((SELECT count(*) FROM transition_binders), 1::bigint, 'an officer reads the binder');
SELECT pg_temp.act_as(5);
SELECT is(pg_temp.try($$ UPDATE governance_meetings SET minutes = 'Mine' WHERE id = pg_temp.x(1) $$), 'refused', 'a social chair does not');
SELECT is(pg_temp.try($$ UPDATE tournament_brackets SET status = 'completed' WHERE id = pg_temp.x(1) $$), 'ok 1', 'but runs the tournament');

-- elections
SELECT pg_temp.act_as(1);
SELECT is((SELECT count(*) FROM club_election_votes), 0::bigint, 'nobody sees how others voted');
SELECT is(pg_temp.try($$ INSERT INTO club_election_votes (org_id, election_id, voter_user_id, candidate_id) VALUES (pg_temp.org(), pg_temp.x(1), pg_temp.u(5), pg_temp.x(12)) $$), 'refused', 'or votes for someone else');
SELECT is(pg_temp.try($$ INSERT INTO club_election_votes (org_id, election_id, voter_user_id, candidate_id) VALUES (pg_temp.org(), pg_temp.x(1), pg_temp.u(1), pg_temp.x(21)) $$), 'refused', 'or for a candidate of another election');
SELECT is(pg_temp.try($$ INSERT INTO club_election_votes (org_id, election_id, voter_user_id, candidate_id) VALUES (pg_temp.org(), pg_temp.x(2), pg_temp.u(1), pg_temp.x(21)) $$), 'refused', 'or after voting closed');
SELECT is(pg_temp.try($$ INSERT INTO club_election_votes (org_id, election_id, voter_user_id, candidate_id) VALUES (pg_temp.org(), pg_temp.x(1), pg_temp.u(1), pg_temp.x(11)) $$), 'ok 1', 'a member votes');
SELECT is(pg_temp.try($$ INSERT INTO club_election_votes (org_id, election_id, voter_user_id, candidate_id) VALUES (pg_temp.org(), pg_temp.x(1), pg_temp.u(1), pg_temp.x(12))
  ON CONFLICT (election_id, voter_user_id) DO UPDATE SET candidate_id = excluded.candidate_id $$), 'ok 1', 'and changes their mind');
SELECT results_eq($$ SELECT election_id, candidate_id, votes FROM club_election_totals(pg_temp.org()) ORDER BY 1 $$,
  $$ VALUES (pg_temp.x(1), NULL::uuid, 2::bigint), (pg_temp.x(2), pg_temp.x(21), 1::bigint) $$, 'open elections give the turnout, closed ones the result');
SELECT pg_temp.act_as(6); SELECT is((SELECT count(*) FROM club_election_totals(pg_temp.org())), 0::bigint, 'and other chapters get neither');

-- their own records
SELECT pg_temp.act_as(1);
SELECT is(pg_temp.try(format($$ INSERT INTO club_service_hours (org_id, member_id, hours, activity, verified) VALUES (pg_temp.org(), pg_temp.m(%s), 2, 'Food bank', %s) $$, who, verified)), expected, 'service hours: ' || label)
FROM (VALUES (1, 'false', 'ok 1', 'own'), (1, 'true', 'refused', 'own, already verified'), (2, 'false', 'refused', 'someone else')) v(who, verified, expected, label);
SELECT is(pg_temp.try($$ UPDATE club_service_hours SET verified = true $$), 'refused', 'and not verified afterwards');
SELECT is(pg_temp.try(format($$ INSERT INTO study_hours (org_id, member_id, session_date, hours) VALUES (pg_temp.org(), pg_temp.m(%s), current_date, 2) $$, who)), expected, 'study hours for person ' || who) FROM (VALUES (1, 'ok 1'), (2, 'refused')) v(who, expected);
SELECT is(pg_temp.try(format($$ INSERT INTO form_responses (form_id, member_id, responses) VALUES (pg_temp.x(1), pg_temp.m(%s), '{}') $$, who)), expected, 'a form answered as person ' || who) FROM (VALUES (1, 'ok 1'), (2, 'refused')) v(who, expected);
SELECT is(pg_temp.try(format($$ INSERT INTO greek_trip_rsvps (trip_id, member_id, status) VALUES (pg_temp.x(1), pg_temp.m(%s), 'attending') $$, who)), expected, 'a trip answer for person ' || who) FROM (VALUES (1, 'ok 1'), (2, 'refused')) v(who, expected);
SELECT is(pg_temp.try(format($$ INSERT INTO interchapter_availability (org_id, user_id, available_dates, semester) VALUES (pg_temp.org(), pg_temp.u(%s), '[]', 'current') $$, who)), expected, 'availability of person ' || who) FROM (VALUES (1, 'ok 1'), (2, 'refused')) v(who, expected);
SELECT pg_temp.act_as(3);
SELECT is(pg_temp.try($$ INSERT INTO study_hours (org_id, member_id, session_date, hours, verified_by, verified_at) VALUES (pg_temp.org(), pg_temp.m(3), current_date, 9, pg_temp.u(3), now()) $$), 'refused', 'an officer does not verify their own hours');
SELECT is(pg_temp.try($$ INSERT INTO greek_trip_rsvps (trip_id, member_id, status) VALUES (pg_temp.x(1), pg_temp.m(2), 'attending') $$), 'ok 1', 'a trip organizer answers for a member');

-- tasks
SELECT pg_temp.act_as(1);
SELECT is(pg_temp.try($$ INSERT INTO tasks (org_id, title, created_by) VALUES (pg_temp.org(), 'New', pg_temp.u(1)) $$), 'ok 1', 'a member creates a task');
SELECT is(pg_temp.try($$ INSERT INTO tasks (org_id, title, created_by) VALUES (pg_temp.org(), 'Fake', pg_temp.u(4)) $$), 'refused', 'but not in the president''s name');
SELECT is(pg_temp.try(format($$ INSERT INTO task_assignees (task_id, user_id, member_id) VALUES (pg_temp.x(%s), pg_temp.u(1), pg_temp.m(1)) $$, t)), expected, 'joins task ' || t) FROM (VALUES (1, 'ok 1'), (2, 'refused'), (3, 'refused')) v(t, expected);
SELECT is(pg_temp.try($$ UPDATE tasks SET status = 'done' WHERE id = pg_temp.x(2) $$), 'ok 1', 'finishes a task assigned to them');
SELECT is(pg_temp.try($$ UPDATE tasks SET assigned_to = pg_temp.u(2) WHERE id = pg_temp.x(2) $$), 'refused', 'but does not hand it to someone else');
SELECT is(pg_temp.try($$ UPDATE tasks SET created_by = pg_temp.u(1) WHERE id = pg_temp.x(2) $$), 'refused', 'or make it their own');
SELECT is(pg_temp.try($$ UPDATE task_comments SET body = 'Changed' WHERE id = pg_temp.x(1) $$), 'refused', 'or rewrite someone''s comment');
SELECT is(pg_temp.try($$ INSERT INTO task_comments (task_id, author_id, body) VALUES (pg_temp.x(1), pg_temp.u(2), 'As them') $$), 'refused', 'or comment as them');
SELECT pg_temp.act_as(4);
SELECT is(pg_temp.try($$ DELETE FROM task_comments WHERE id = pg_temp.x(1) $$), 'ok 1', 'someone who manages tasks can remove a comment');
SELECT is(pg_temp.try($$ UPDATE tasks SET assigned_to = pg_temp.u(2) WHERE id = pg_temp.x(2) $$), 'ok 1', 'and reassign a task');
SELECT pg_temp.act_as(2);
SELECT is(pg_temp.try($$ UPDATE org_members SET status = 'removed' WHERE user_id = pg_temp.u(2) $$), 'ok 1', 'a member with tasks can still leave');

-- photos
SELECT pg_temp.act_as(1);
SELECT is(pg_temp.try(format($$ INSERT INTO photos (org_id, uploaded_by, storage_path, status) VALUES (pg_temp.org(), pg_temp.u(%s), 'p', %L) $$, who, st)), expected, 'photo: ' || label)
FROM (VALUES (1, 'pending', 'ok 1', 'waits for approval'), (1, 'approved', 'refused', 'not approved by the uploader'), (4, 'pending', 'refused', 'not in someone else''s name')) v(who, st, expected, label);
SELECT pg_temp.act_as(5); SELECT is(pg_temp.try($$ INSERT INTO photos (org_id, uploaded_by, storage_path, status) VALUES (pg_temp.org(), pg_temp.u(5), 'p', 'approved') $$), 'ok 1', 'an officer posts straight away');
RESET ROLE;
UPDATE organizations SET settings = '{"photo_permissions":{"require_approval":false,"who_can_upload":"all_members"}}' WHERE id = pg_temp.org();
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(1); SELECT is(pg_temp.try($$ INSERT INTO photos (org_id, uploaded_by, storage_path, status) VALUES (pg_temp.org(), pg_temp.u(1), 'p', 'approved') $$), 'ok 1', 'without approval when the chapter turned it off');
RESET ROLE;
UPDATE organizations SET settings = '{"photo_permissions":{"who_can_upload":"officers_only"}}' WHERE id = pg_temp.org();
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(1); SELECT is(pg_temp.try($$ INSERT INTO photos (org_id, uploaded_by, storage_path, status) VALUES (pg_temp.org(), pg_temp.u(1), 'p', 'pending') $$), 'refused', 'and not at all when only officers may upload');

-- between chapters
SELECT is(pg_temp.try($$ INSERT INTO messages (org_id, sender_id, body, audience, recipient_org_id) VALUES (pg_temp.org(1), pg_temp.u(1), 'Hi', 'interchapter', pg_temp.org(2)) $$), 'refused', 'a member does not write for the chapter');
SELECT is(pg_temp.try($$ INSERT INTO interchapter_workspaces (proposal_id, org_ids, title) VALUES (pg_temp.x(1), ARRAY[pg_temp.org(1), pg_temp.org(2)], 'W') $$), 'refused', 'or open a workspace');
SELECT pg_temp.act_as(5);
SELECT is(pg_temp.try(format($$ INSERT INTO messages (org_id, sender_id, body, audience, recipient_org_id) VALUES (pg_temp.org(1), pg_temp.u(5), 'Hi', 'interchapter', pg_temp.org(%s)) $$, o)), expected, 'an officer writes to chapter ' || o) FROM (VALUES (2, 'ok 1'), (3, 'refused')) v(o, expected);
SELECT is(pg_temp.try(format($$ INSERT INTO interchapter_workspaces (id, proposal_id, org_ids, title) VALUES (pg_temp.x(%s), pg_temp.x(%s), ARRAY[pg_temp.org(1), pg_temp.org(%s)], 'W') $$, p, p, o)), expected, label)
FROM (VALUES (1, 3, 'refused', 'a workspace does not include a chapter that wasn''t asked'), (2, 2, 'refused', 'or start before the proposal is accepted'), (1, 2, 'ok 1', 'then it opens')) v(p, o, expected, label);
SELECT pg_temp.act_as(7);
SELECT is((SELECT count(*) FROM messages WHERE recipient_org_id = pg_temp.org(2)), 1::bigint, 'the other chapter reads the message');
SELECT is((SELECT count(*) FROM interchapter_workspaces), 1::bigint, 'and the workspace');
SELECT is(pg_temp.try($$ UPDATE interchapter_workspaces SET title = 'Mine' $$), 'refused', 'its members do not edit it');
SELECT pg_temp.act_as(6); SELECT is(pg_temp.try($$ UPDATE interchapter_workspaces SET title = 'Ours' $$), 'ok 1', 'its officers do');

SELECT * FROM finish();
ROLLBACK;
