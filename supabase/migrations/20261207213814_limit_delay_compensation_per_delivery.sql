-- Prevent repeated traffic or waiting claims from multiplying the per-delivery cap.
CREATE UNIQUE INDEX IF NOT EXISTS delivery_delay_claims_one_approved_or_pending_per_delivery_kind
ON public.delivery_delay_claims (
  assignment_id,
  (CASE WHEN claim_type IN ('TRAFFIC','ROAD_CLOSURE') THEN 'TRAFFIC' ELSE 'WAITING' END)
)
WHERE status IN ('PENDING','APPROVED');
