-- A new request to be paid back told every officer, the social chair included.
-- It now tells the people who can approve it: owner, president, vice president
-- and treasurer (the same list as TREASURER approval in
-- lib/reimbursement-routing.ts), and not the person asking, who can't approve
-- their own. Notices already sent stay. Safe to run again.
CREATE OR REPLACE FUNCTION public.trg_notify_reimbursement_submitted()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.notifications (user_id, org_id, type, title, body, link)
  SELECT om.user_id, NEW.org_id, 'reimbursement_status', 'New reimbursement request',
    COALESCE(NEW.submitted_by_name, 'A member') || ' requested $' || NEW.amount || ' for ' || NEW.category || '.',
    '/reimbursements'
  FROM public.org_members om
  WHERE om.org_id = NEW.org_id
    AND om.user_id IS NOT NULL
    AND om.user_id IS DISTINCT FROM NEW.submitted_by
    AND om.status::text NOT IN ('removed', 'pending_invite', 'suspended')
    AND om.role IN ('owner', 'president', 'vice_president', 'treasurer');
  RETURN NEW;
END;
$$;
