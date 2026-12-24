-- Points are awarded once.
--
-- The app looked for an earlier award and then added one, so two requests at
-- the same moment both added one. Finishing a task had no check at all:
-- reopening it and finishing it again paid again. The database now refuses a
-- second award for the same person and event, the same person and task, or the
-- same point request. Points an officer adds by hand have none of these links
-- and are not limited. Each repeat of a recurring task is a new task.
--
-- Awards already doubled keep their points, so nobody's total changes here.
-- They lose the link to the event or request and say so in their reason, so an
-- officer can find them and decide.
--
-- Safe to run twice. Run it before the app version that writes task_id.

ALTER TABLE public.member_point_entries
  ADD COLUMN IF NOT EXISTS task_id uuid REFERENCES public.tasks(id) ON DELETE SET NULL;

WITH repeats AS (
  SELECT id, row_number() OVER (PARTITION BY member_id, event_id ORDER BY created_at, id) AS n
  FROM public.member_point_entries
  WHERE event_id IS NOT NULL AND entry_type = 'earned'
)
UPDATE public.member_point_entries e
SET event_id = NULL, reason = concat_ws(' ', e.reason, '(possible duplicate)')
FROM repeats r WHERE r.id = e.id AND r.n > 1;

-- Keep the award the request itself points to, if there is one.
WITH repeats AS (
  SELECT e.id, row_number() OVER (
    PARTITION BY e.request_id ORDER BY (q.point_entry_id IS NOT DISTINCT FROM e.id) DESC, e.created_at, e.id
  ) AS n
  FROM public.member_point_entries e
  LEFT JOIN public.point_requests q ON q.id = e.request_id
  WHERE e.request_id IS NOT NULL
)
UPDATE public.member_point_entries e
SET request_id = NULL, reason = concat_ws(' ', e.reason, '(possible duplicate)')
FROM repeats r WHERE r.id = e.id AND r.n > 1;

CREATE UNIQUE INDEX IF NOT EXISTS uq_member_points_event
  ON public.member_point_entries (member_id, event_id) WHERE event_id IS NOT NULL AND entry_type = 'earned';
CREATE UNIQUE INDEX IF NOT EXISTS uq_member_points_task
  ON public.member_point_entries (member_id, task_id) WHERE task_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_member_points_request
  ON public.member_point_entries (request_id) WHERE request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_fk_member_point_entries_task_id
  ON public.member_point_entries (task_id);
