-- 231: who a repeating charge is for.
--
-- "Every active member" also billed the group's parents, alumni, advisor and
-- campus staff, because they are active people in the group too. New charges
-- leave them out unless the treasurer asks for them, and a repeating charge
-- has to remember that choice for its next cycle.
-- Existing charges keep billing exactly who they billed before (true).
-- Additive and safe to run twice.

ALTER TABLE public.payment_items
  ADD COLUMN IF NOT EXISTS include_supporters boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN public.payment_items.include_supporters IS
  'Whether the charge also goes to advisors, alumni, parents and campus staff (lib/member-kinds.ts). A repeating charge reads it every cycle.';
