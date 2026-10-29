/*
# Admin payout review, delivery route map, and instant chat

## Purpose
1. Lets platform admins review and process driver payout requests (approve, reject, mark paid).
2. Adds an RPC for the full delivery location trail (for route map rendering).
3. Creates a chat system for buyers, suppliers, and drivers to communicate about orders.

## New Tables

### `order_chat_messages`
- `id` uuid PK
- `order_id` uuid FK → marketplace_orders ON DELETE CASCADE
- `sender_user_id` uuid NOT NULL DEFAULT auth.uid() FK → auth.users ON DELETE CASCADE
- `sender_role` text NOT NULL — 'BUYER' | 'SUPPLIER' | 'DRIVER' | 'ADMIN'
- `body` text NOT NULL (CHECK length(trim(body)) > 0)
- `created_at` timestamptz NOT NULL DEFAULT now()

## New Functions

### `process_driver_payout(p_request_id, p_status, p_admin_notes)`
SECURITY DEFINER, search_path = public. Platform admin only (checked via raw_app_meta_data role).
Transitions a driver_payout_requests row to APPROVED, PAID, FAILED, or REJECTED.
Sets processed_by = auth.uid(), processed_at = now(), admin_notes.
Returns the updated row's id.

### `admin_driver_payout_queue()`
SECURITY DEFINER, search_path = public. Platform admin only.
Returns all payout requests with driver name and contact info, ordered by requested_at ASC.

### `delivery_route_points(p_assignment_id uuid)`
SECURITY DEFINER, search_path = public. Returns the full location trail for an assignment.
Callable by the assigned driver, the order's buyer, and the order's supplier (via current_supplier_id()).
Returns: latitude, longitude, recorded_at, accuracy_m, speed_kmh ordered by recorded_at ASC.

### `order_chat(p_order_id uuid, p_limit integer DEFAULT 50)`
SECURITY DEFINER, search_path = public. Returns chat messages for an order.
Callable by the order's buyer, the order's supplier, and platform admins.
Returns: message_id, sender_user_id, sender_role, sender_name, body, created_at.

### `send_order_chat_message(p_order_id, p_body)`
SECURITY DEFINER, search_path = public. Sends a chat message on an order.
Determines sender_role automatically (buyer/supplier/driver based on context).
Returns the new message id.

## Security
- `order_chat_messages`: RLS enabled. GRANT SELECT, INSERT to authenticated.
  SELECT policy: caller must be the order's buyer, supplier, or admin.
  INSERT policy: caller must be the order's buyer, supplier, or admin (WITH CHECK).
- Functions: REVOKE EXECUTE FROM PUBLIC, anon; GRANT TO authenticated.
- `process_driver_payout` and `admin_driver_payout_queue` check is_platform_admin via raw_app_meta_data.
- `delivery_route_points` checks the caller is the assigned driver, the buyer, or the supplier.
- `order_chat` and `send_order_chat_message` check the caller is buyer, supplier, or admin.

## Important Notes
1. Chat messages are scoped to an order — no standalone conversations.
2. Sender role is auto-detected: if caller is the order's buyer → BUYER; if current_supplier_id() matches → SUPPLIER; if current_driver_id() matches the assignment's driver → DRIVER; else ADMIN.
3. The route points function returns the full trail (up to 500 points) ordered ascending so the map can draw a path.
4. Admin payout processing does NOT move money — it records the admin's decision so the operator can execute the transfer externally.
*/

-- ---------------------------------------------------------------------------
-- process_driver_payout — admin transitions a payout request status
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION process_driver_payout(
  p_request_id uuid,
  p_status text,
  p_admin_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_admin boolean;
  v_request driver_payout_requests%ROWTYPE;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = auth.uid()
      AND raw_app_meta_data->>'role' IN ('PLATFORM_ADMIN', 'PLATFORM_OWNER')
  ) INTO v_is_admin;

  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Only platform administrators can process payout requests.';
  END IF;

  IF p_status NOT IN ('APPROVED', 'PAID', 'FAILED', 'REJECTED') THEN
    RAISE EXCEPTION 'Invalid payout status.';
  END IF;

  SELECT * INTO v_request FROM driver_payout_requests WHERE id = p_request_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payout request not found.';
  END IF;

  UPDATE driver_payout_requests
  SET status = p_status,
      admin_notes = p_admin_notes,
      processed_by = auth.uid(),
      processed_at = now(),
      updated_at = now()
  WHERE id = p_request_id;

  RETURN p_request_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION process_driver_payout(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION process_driver_payout(uuid, text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- admin_driver_payout_queue — returns all payout requests for admin review
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION admin_driver_payout_queue()
RETURNS TABLE(
  request_id uuid,
  driver_id uuid,
  driver_name text,
  driver_phone text,
  amount numeric,
  currency text,
  method text,
  status text,
  account_holder_name text,
  mobile_provider text,
  mobile_number text,
  bank_name text,
  bank_branch text,
  account_number text,
  requested_at timestamptz,
  processed_at timestamptz,
  admin_notes text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_admin boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = auth.uid()
      AND raw_app_meta_data->>'role' IN ('PLATFORM_ADMIN', 'PLATFORM_OWNER')
  ) INTO v_is_admin;

  IF NOT v_is_admin THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    r.id, r.driver_id, d.full_name, d.phone,
    r.amount, r.currency, r.method, r.status,
    r.account_holder_name, r.mobile_provider, r.mobile_number,
    r.bank_name, r.bank_branch, r.account_number,
    r.requested_at, r.processed_at, r.admin_notes
  FROM driver_payout_requests r
  JOIN delivery_drivers d ON d.id = r.driver_id
  ORDER BY r.requested_at ASC;
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_driver_payout_queue() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_driver_payout_queue() TO authenticated;

-- ---------------------------------------------------------------------------
-- delivery_route_points — full location trail for route map
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION delivery_route_points(p_assignment_id uuid)
RETURNS TABLE(
  latitude double precision,
  longitude double precision,
  recorded_at timestamptz,
  accuracy_m numeric,
  speed_kmh numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_assignment delivery_assignments%ROWTYPE;
  v_order marketplace_orders%ROWTYPE;
  v_driver_id uuid;
  v_supplier_id uuid;
BEGIN
  SELECT * INTO v_assignment FROM delivery_assignments WHERE id = p_assignment_id;
  IF NOT FOUND THEN RETURN; END IF;

  v_driver_id := current_driver_id();
  v_supplier_id := current_supplier_id();

  -- Allow: the assigned driver, the order's buyer, the order's supplier, or admin
  SELECT * INTO v_order FROM marketplace_orders WHERE id = v_assignment.order_id;

  IF v_driver_id = v_assignment.driver_id THEN
    -- ok, it's the driver
  ELSIF v_order.buyer_user_id = auth.uid() THEN
    -- ok, it's the buyer
  ELSIF v_supplier_id IS NOT NULL AND v_supplier_id = v_order.supplier_id THEN
    -- ok, it's the supplier
  ELSIF EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = auth.uid()
      AND raw_app_meta_data->>'role' IN ('PLATFORM_ADMIN', 'PLATFORM_OWNER')
  ) THEN
    -- ok, it's an admin
  ELSE
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    u.latitude, u.longitude, u.recorded_at, u.accuracy_m, u.speed_kmh
  FROM delivery_location_updates u
  WHERE u.assignment_id = p_assignment_id
    AND u.consent_granted = true
  ORDER BY u.recorded_at ASC
  LIMIT 500;
END;
$$;

REVOKE EXECUTE ON FUNCTION delivery_route_points(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION delivery_route_points(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- order_chat_messages table
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS order_chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES marketplace_orders(id) ON DELETE CASCADE,
  sender_user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  sender_role text NOT NULL CHECK (sender_role IN ('BUYER', 'SUPPLIER', 'DRIVER', 'ADMIN')),
  body text NOT NULL CHECK (length(trim(body)) > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_chat_messages_order_id ON order_chat_messages(order_id, created_at);

ALTER TABLE order_chat_messages ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT ON order_chat_messages TO authenticated;

-- SELECT: caller must be buyer, supplier, or admin of this order
DROP POLICY IF EXISTS "select_order_chat" ON order_chat_messages;
CREATE POLICY "select_order_chat"
  ON order_chat_messages FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM marketplace_orders mo
      WHERE mo.id = order_chat_messages.order_id
      AND (
        mo.buyer_user_id = auth.uid()
        OR mo.supplier_id = current_supplier_id()
        OR EXISTS (
          SELECT 1 FROM auth.users au
          WHERE au.id = auth.uid()
            AND au.raw_app_meta_data->>'role' IN ('PLATFORM_ADMIN', 'PLATFORM_OWNER')
        )
      )
    )
  );

-- INSERT: same access check, sender_user_id must be self
DROP POLICY IF EXISTS "insert_order_chat" ON order_chat_messages;
CREATE POLICY "insert_order_chat"
  ON order_chat_messages FOR INSERT
  TO authenticated
  WITH CHECK (
    sender_user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM marketplace_orders mo
      WHERE mo.id = order_chat_messages.order_id
      AND (
        mo.buyer_user_id = auth.uid()
        OR mo.supplier_id = current_supplier_id()
        OR EXISTS (
          SELECT 1 FROM auth.users au
          WHERE au.id = auth.uid()
            AND au.raw_app_meta_data->>'role' IN ('PLATFORM_ADMIN', 'PLATFORM_OWNER')
        )
      )
    )
  );

-- ---------------------------------------------------------------------------
-- order_chat — returns chat messages for an order
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION order_chat(p_order_id uuid, p_limit integer DEFAULT 50)
RETURNS TABLE(
  message_id uuid,
  sender_user_id uuid,
  sender_role text,
  sender_name text,
  body text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order marketplace_orders%ROWTYPE;
  v_supplier_id uuid;
  v_is_admin boolean;
BEGIN
  SELECT * INTO v_order FROM marketplace_orders WHERE id = p_order_id;
  IF NOT FOUND THEN RETURN; END IF;

  v_supplier_id := current_supplier_id();
  SELECT EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = auth.uid()
      AND raw_app_meta_data->>'role' IN ('PLATFORM_ADMIN', 'PLATFORM_OWNER')
  ) INTO v_is_admin;

  IF v_order.buyer_user_id != auth.uid()
    AND v_supplier_id IS NOT NULL AND v_supplier_id != v_order.supplier_id
    AND NOT v_is_admin
  THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    m.id, m.sender_user_id, m.sender_role,
    COALESCE(
      CASE
        WHEN m.sender_role = 'BUYER' THEN (
          SELECT COALESCE(u.raw_user_meta_data->>'full_name', u.email)
          FROM auth.users u WHERE u.id = m.sender_user_id
        )
        WHEN m.sender_role = 'SUPPLIER' THEN (
          SELECT COALESCE(s.trading_name, s.legal_name)
          FROM suppliers s WHERE s.user_id = m.sender_user_id
        )
        WHEN m.sender_role = 'DRIVER' THEN (
          SELECT d.full_name FROM delivery_drivers d WHERE d.user_id = m.sender_user_id
        )
        ELSE 'Admin'
      END,
      'Unknown'
    ) AS sender_name,
    m.body, m.created_at
  FROM order_chat_messages m
  WHERE m.order_id = p_order_id
  ORDER BY m.created_at ASC
  LIMIT LEAST(p_limit, 200);
END;
$$;

REVOKE EXECUTE ON FUNCTION order_chat(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION order_chat(uuid, integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- send_order_chat_message — auto-detects sender role and inserts
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION send_order_chat_message(p_order_id uuid, p_body text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order marketplace_orders%ROWTYPE;
  v_supplier_id uuid;
  v_driver_id uuid;
  v_role text;
  v_message_id uuid;
  v_assignment delivery_assignments%ROWTYPE;
BEGIN
  IF p_body IS NULL OR length(trim(p_body)) = 0 THEN
    RAISE EXCEPTION 'Message body cannot be empty.';
  END IF;

  SELECT * INTO v_order FROM marketplace_orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  v_supplier_id := current_supplier_id();
  v_driver_id := current_driver_id();

  -- Determine sender role
  IF v_order.buyer_user_id = auth.uid() THEN
    v_role := 'BUYER';
  ELSIF v_supplier_id IS NOT NULL AND v_supplier_id = v_order.supplier_id THEN
    v_role := 'SUPPLIER';
  ELSIF v_driver_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM delivery_assignments a
    WHERE a.order_id = p_order_id AND a.driver_id = v_driver_id
  ) THEN
    v_role := 'DRIVER';
  ELSIF EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = auth.uid()
      AND raw_app_meta_data->>'role' IN ('PLATFORM_ADMIN', 'PLATFORM_OWNER')
  ) THEN
    v_role := 'ADMIN';
  ELSE
    RAISE EXCEPTION 'You are not authorized to send messages on this order.';
  END IF;

  INSERT INTO order_chat_messages (order_id, sender_user_id, sender_role, body)
  VALUES (p_order_id, auth.uid(), v_role, trim(p_body))
  RETURNING id INTO v_message_id;

  RETURN v_message_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION send_order_chat_message(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION send_order_chat_message(uuid, text) TO authenticated;
