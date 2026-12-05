-- Only one unresolved payment attempt may exist for an invoice at a time.
-- Failed/abandoned attempts remain in the audit trail but no longer hold this index.
CREATE UNIQUE INDEX IF NOT EXISTS vet_payment_transactions_one_pending_per_invoice
ON public.vet_payment_transactions (invoice_id)
WHERE invoice_id IS NOT NULL AND status = 'PENDING';
