/*
# Disputed orders queue for platform administrators

## 1. Why

The dispute queue needs to show an administrator whose order it is and who raised
the complaint. Buyer names are not stored on the order itself - they live in the
authentication record - and an administrator cannot read the authentication table
directly through the Data API. This function assembles the queue server-side
instead, in the same way the order chat already resolves sender names.

## 2. New function: disputed_orders_queue

Returns every order currently under dispute, oldest first, with:
- the full order row (including the buyer's stated reason and the disputed date),
- `supplier_name` - the trading name, falling back to the legal name,
- `buyer_name` - the buyer's profile name, falling back to their email address,
- `order_age_hours` - how long ago the dispute was raised, so the queue can be
  triaged by how long a buyer has been waiting.

## 3. Security

SECURITY DEFINER with a pinned search_path, so it can read the authentication
record to resolve a name. It is revoked from PUBLIC and anon, granted only to
authenticated, and it raises an error for anyone who is not a platform
administrator, so a supplier or buyer calling it gets nothing.
*/

CREATE OR REPLACE FUNCTION public.disputed_orders_queue()
RETURNS TABLE(
  id uuid,
  order_number text,
  buyer_user_id uuid,
  supplier_id uuid,
  status text,
  currency text,
  subtotal numeric,
  discount_total numeric,
  delivery_fee numeric,
  tax_total numeric,
  total_amount numeric,
  commission_amount numeric,
  supplier_payable numeric,
  delivery_address text,
  payment_id uuid,
  created_at timestamptz,
  delivered_at timestamptz,
  updated_at timestamptz,
  refund_amount numeric,
  refunded_at timestamptz,
  dispute_reason text,
  disputed_at timestamptz,
  dispute_resolution text,
  supplier_name text,
  buyer_name text,
  order_age_hours numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may view the dispute queue'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    o.id,
    o.order_number,
    o.buyer_user_id,
    o.supplier_id,
    o.status,
    o.currency,
    o.subtotal,
    o.discount_total,
    o.delivery_fee,
    o.tax_total,
    o.total_amount,
    o.commission_amount,
    o.supplier_payable,
    o.delivery_address,
    o.payment_id,
    o.created_at,
    o.delivered_at,
    o.updated_at,
    o.refund_amount,
    o.refunded_at,
    o.dispute_reason,
    o.disputed_at,
    o.dispute_resolution,
    COALESCE(s.trading_name, s.legal_name) AS supplier_name,
    (SELECT COALESCE(u.raw_user_meta_data->>'full_name', u.email)
       FROM auth.users u WHERE u.id = o.buyer_user_id) AS buyer_name,
    ROUND(EXTRACT(EPOCH FROM (now() - COALESCE(o.disputed_at, o.updated_at))) / 3600.0, 1)
      AS order_age_hours
  FROM marketplace_orders o
  LEFT JOIN suppliers s ON s.id = o.supplier_id
  WHERE o.status = 'DISPUTED'
  ORDER BY COALESCE(o.disputed_at, o.updated_at) ASC;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.disputed_orders_queue() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.disputed_orders_queue() TO authenticated;
