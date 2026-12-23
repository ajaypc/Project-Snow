-- Roles become a table, and org_members.role must name one of them.
-- Before this, org_members.role was free text: a typo such as 'tresurer' was saved,
-- and the member silently got no permissions anywhere.
-- Keys and labels match ROLE_LABELS in lib/permissions.ts (tests/unit/role-catalog.test.ts checks this).
CREATE TABLE IF NOT EXISTS public.roles (
  key text PRIMARY KEY,
  label text NOT NULL
);

ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS roles_read ON public.roles;
CREATE POLICY roles_read ON public.roles FOR SELECT TO authenticated USING (true);
REVOKE ALL ON public.roles FROM anon;
GRANT SELECT ON public.roles TO authenticated;

INSERT INTO public.roles (key, label) VALUES
  ('owner', 'Owner/Admin'),
  ('president', 'President'),
  ('vice_president', 'Vice President'),
  ('treasurer', 'Treasurer'),
  ('secretary', 'Secretary'),
  ('social_chair', 'Social Chair'),
  ('recruitment_chair', 'Recruitment Chair'),
  ('risk_manager', 'Risk Manager'),
  ('philanthropy_chair', 'Philanthropy Chair'),
  ('alumni_chair', 'Alumni Chair'),
  ('nme_chair', 'New Member Educator'),
  ('standards_chair', 'Standards Chair'),
  ('pr_chair', 'PR/Social Media Chair'),
  ('advisor', 'Advisor'),
  ('general_member', 'General Member'),
  ('alumni', 'Alumni/Alumnae'),
  ('parent', 'Parent/Guardian'),
  ('university_admin', 'University Admin'),
  ('captain', 'Captain'),
  ('co_captain', 'Co-Captain'),
  ('coach', 'Coach'),
  ('travel_coordinator', 'Travel Coordinator'),
  ('equipment_manager', 'Equipment Manager'),
  ('safety_officer', 'Safety Officer'),
  ('tryout_coordinator', 'Tryout Coordinator'),
  ('player', 'Player'),
  ('campus_rec_admin', 'Campus Recreation Admin')
ON CONFLICT (key) DO UPDATE SET label = excluded.label;

-- Stop with a clear message, instead of a bare foreign key error, if any existing
-- row names a role that is not in the catalog. Fix those rows, then run this again.
DO $$
DECLARE bad text;
BEGIN
  SELECT string_agg(DISTINCT format('%s (%s)', role, src), ', ') INTO bad
  FROM (
    SELECT m.role, 'org_members' AS src FROM public.org_members m
    UNION ALL
    SELECT rp.role, 'role_permissions' FROM public.role_permissions rp
  ) r
  WHERE NOT EXISTS (SELECT 1 FROM public.roles x WHERE x.key = r.role);
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'Unknown roles must be fixed before migration 220: %', bad;
  END IF;
END;
$$;

ALTER TABLE public.org_members DROP CONSTRAINT IF EXISTS org_members_role_fkey;
ALTER TABLE public.org_members
  ADD CONSTRAINT org_members_role_fkey FOREIGN KEY (role) REFERENCES public.roles(key) ON UPDATE CASCADE;

ALTER TABLE public.role_permissions DROP CONSTRAINT IF EXISTS role_permissions_role_fkey;
ALTER TABLE public.role_permissions
  ADD CONSTRAINT role_permissions_role_fkey FOREIGN KEY (role) REFERENCES public.roles(key) ON UPDATE CASCADE;
