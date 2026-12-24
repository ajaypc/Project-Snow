-- When a request was sent back, the member's notice read "Reimbursement
-- needs_info ... was needs_info." It now says so in words. Notices already sent
-- are not changed. Safe to run again.
CREATE OR REPLACE FUNCTION public.trg_notify_reimbursement_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  asks_more boolean := NEW.status::text = 'needs_info';
BEGIN
  IF NEW.status <> OLD.status AND NEW.submitted_by IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, org_id, type, title, body, link)
    VALUES (
      NEW.submitted_by, NEW.org_id, 'reimbursement_status',
      CASE WHEN asks_more THEN 'Reimbursement needs more information' ELSE 'Reimbursement ' || NEW.status END,
      'Your reimbursement request for $' || NEW.amount ||
        CASE WHEN asks_more THEN ' needs more information. Open it to see what is missing.' ELSE ' was ' || NEW.status || '.' END,
      '/reimbursements'
    );
  END IF;
  RETURN NEW;
END;
$$;
