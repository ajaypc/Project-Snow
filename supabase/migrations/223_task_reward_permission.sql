-- Only people who manage tasks or points can put points on a task.
--
-- Any member may create a task and finish it, and finishing pays the reward,
-- so any member could give themselves points. Members can still create and
-- edit tasks; they can't set the reward, change who gets it, or carry a
-- rewarded task into another chapter. Rewards already set stay as they are,
-- and people without the permission can still edit the rest of those tasks.
--
-- Server jobs (no signed-in person) are not limited. Safe to run twice.

CREATE OR REPLACE FUNCTION public.trg_tasks_reward_permission() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.point_reward <= 0 THEN RETURN NEW; END IF;
  ELSIF greatest(NEW.point_reward, OLD.point_reward) <= 0
    OR (NEW.point_reward, NEW.point_reward_recipient, NEW.point_reward_open, NEW.org_id)
       IS NOT DISTINCT FROM (OLD.point_reward, OLD.point_reward_recipient, OLD.point_reward_open, OLD.org_id) THEN
    RETURN NEW;
  END IF;
  IF public.has_permission(NEW.org_id, 'manage_tasks') OR public.has_permission(NEW.org_id, 'manage_points') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Only people who manage tasks or points can set a reward.' USING ERRCODE = '42501';
END $$;

DROP TRIGGER IF EXISTS trg_tasks_reward_permission ON public.tasks;
CREATE TRIGGER trg_tasks_reward_permission BEFORE INSERT OR UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.trg_tasks_reward_permission();
