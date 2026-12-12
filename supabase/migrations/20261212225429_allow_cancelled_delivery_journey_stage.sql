-- Make cancellation an explicit terminal delivery journey state.
ALTER TABLE public.delivery_assignments
  DROP CONSTRAINT IF EXISTS delivery_assignments_journey_stage_check;

ALTER TABLE public.delivery_assignments
  ADD CONSTRAINT delivery_assignments_journey_stage_check
  CHECK (journey_stage = ANY (ARRAY[
    'OFFERED'::text,
    'TO_SUPPLIER'::text,
    'AT_SUPPLIER'::text,
    'TO_BUYER'::text,
    'AT_BUYER'::text,
    'COMPLETED'::text,
    'FAILED'::text,
    'DECLINED'::text,
    'CANCELLED'::text
  ]));
