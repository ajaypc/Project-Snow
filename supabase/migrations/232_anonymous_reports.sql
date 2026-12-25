-- 232: an anonymous incident report never holds the name of the person who wrote it.
--
-- Picking "Anonymous report" as the kind of report stored the writer's name and
-- marked the report as not anonymous. The app stored the kind in front of the
-- text ("[anonymous] ..."), so those reports can be found and put right.
-- Safe to run twice.

UPDATE public.incident_reports
   SET is_anonymous = true
 WHERE description LIKE '[anonymous] %' AND is_anonymous IS DISTINCT FROM true;

UPDATE public.incident_reports
   SET reported_by = NULL
 WHERE is_anonymous AND reported_by IS NOT NULL;

-- The kind is no longer written into the text: "anonymous" and "referred" have their own columns.
UPDATE public.incident_reports
   SET description = regexp_replace(description, '^\[(general|anonymous|standards_referral)\] ', '')
 WHERE description ~ '^\[(general|anonymous|standards_referral)\] ';

ALTER TABLE public.incident_reports DROP CONSTRAINT IF EXISTS incident_reports_anonymous_has_no_name;
ALTER TABLE public.incident_reports
  ADD CONSTRAINT incident_reports_anonymous_has_no_name CHECK (is_anonymous IS NOT TRUE OR reported_by IS NULL);
