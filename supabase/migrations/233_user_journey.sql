-- 233: how people move through the app, and which jobs they finish.
--
-- user_journey   one row for each page opened, form opened and save.
-- user_journeys  one row per visit: the path the person took.
-- user_workflows one row per job: done, refused, failed or left.
--
-- Holds ids, page addresses without record ids, and results. Never what was
-- typed, and never pages that must stay private (lib/journey.ts).
-- Only the server and people with the database can read it. Rows are kept 90 days.
-- Additive and safe to run twice.

CREATE TABLE IF NOT EXISTS public.user_journey (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  org_id     uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  visit_id   uuid NOT NULL,
  at         timestamptz NOT NULL DEFAULT now(),
  kind       text NOT NULL CHECK (kind IN ('page', 'form', 'save')),
  page       text NOT NULL CHECK (length(page) <= 200),
  workflow   text CHECK (length(workflow) <= 120),
  status     integer,
  ms         integer CHECK (ms >= 0),
  request_id text CHECK (request_id ~ '^[0-9a-z]{8}$'),
  CONSTRAINT user_journey_save_has_a_workflow CHECK ((kind = 'save') = (workflow IS NOT NULL))
);
COMMENT ON TABLE public.user_journey IS 'Pages opened, forms opened and saves. See migration 233 and lib/journey.ts.';

CREATE INDEX IF NOT EXISTS idx_user_journey_visit ON public.user_journey (visit_id, at, id);
CREATE INDEX IF NOT EXISTS idx_user_journey_user ON public.user_journey (user_id, at DESC);
CREATE INDEX IF NOT EXISTS idx_user_journey_org ON public.user_journey (org_id, at DESC);
CREATE INDEX IF NOT EXISTS idx_user_journey_at ON public.user_journey (at);

-- No policies: the app's own people can't read or write it.
ALTER TABLE public.user_journey ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_journey FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.user_journey TO service_role;

CREATE OR REPLACE VIEW public.user_journeys WITH (security_invoker = true) AS
WITH visits AS (
  SELECT visit_id, user_id,
         (array_agg(org_id ORDER BY at DESC, id DESC) FILTER (WHERE org_id IS NOT NULL))[1] AS org_id,
         min(at) AS started_at, max(at) AS ended_at,
         count(*) FILTER (WHERE kind = 'page') AS pages,
         count(*) FILTER (WHERE kind = 'save' AND status BETWEEN 200 AND 399) AS saves,
         count(*) FILTER (WHERE kind = 'save' AND status NOT BETWEEN 200 AND 399) AS problems,
         string_agg(CASE WHEN kind = 'save' THEN '[' || workflow || ']' ELSE page END, ' > ' ORDER BY at, id) FILTER (WHERE kind <> 'form') AS path
    FROM public.user_journey
   GROUP BY visit_id, user_id
)
SELECT v.started_at, v.ended_at, p.full_name AS person, m.role::text AS role, o.name AS group_name,
       v.pages, v.saves, v.problems, v.path, v.visit_id, v.user_id, v.org_id
  FROM visits v
  LEFT JOIN public.profiles p ON p.id = v.user_id
  LEFT JOIN public.organizations o ON o.id = v.org_id
  LEFT JOIN public.org_members m ON m.user_id = v.user_id AND m.org_id = v.org_id;

-- A job starts when its form or page was opened, and ends at the save. A form
-- that was opened and then left without a save is a job left unfinished.
CREATE OR REPLACE VIEW public.user_workflows WITH (security_invoker = true) AS
WITH steps AS (
  SELECT j.*,
         lead(kind) OVER w AS next_kind,
         lead(at) OVER w AS next_at,
         max(at) FILTER (WHERE kind <> 'save') OVER (PARTITION BY visit_id ORDER BY at, id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS opened_at
    FROM public.user_journey j
  WINDOW w AS (PARTITION BY visit_id ORDER BY at, id)
)
SELECT CASE WHEN s.kind = 'form' THEN s.at ELSE coalesce(s.opened_at, s.at) END AS started_at,
       CASE WHEN s.kind = 'form' THEN s.next_at ELSE s.at END AS ended_at,
       p.full_name AS person, m.role::text AS role, o.name AS group_name,
       coalesce(s.workflow, 'A form on ' || s.page) AS workflow,
       CASE WHEN s.kind = 'form' THEN 'left'
            WHEN s.status BETWEEN 200 AND 399 THEN 'done'
            WHEN s.status BETWEEN 400 AND 499 THEN 'refused'
            ELSE 'failed' END AS result,
       s.page, s.status, s.ms AS save_ms, s.request_id, s.visit_id, s.user_id, s.org_id, s.id
  FROM steps s
  LEFT JOIN public.profiles p ON p.id = s.user_id
  LEFT JOIN public.organizations o ON o.id = s.org_id
  LEFT JOIN public.org_members m ON m.user_id = s.user_id AND m.org_id = s.org_id
 WHERE s.kind = 'save' OR (s.kind = 'form' AND s.next_kind IS DISTINCT FROM 'save' AND (s.next_at IS NOT NULL OR s.at < now() - interval '30 minutes'));

REVOKE ALL ON public.user_journeys, public.user_workflows FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.user_journeys, public.user_workflows TO service_role;
