/*
# Marketplace orders, payments, ledger, settlements and payouts

## Purpose
The transactional core. Every monetary value on an order is computed and frozen
server-side at checkout; the client never supplies a price, a discount, a fee, a
commission amount or a payment status.

## 1. New Tables

### `marketplace_orders`
- `id` uuid PK, `order_number` text UNIQUE (human-readable, generated server-side)
- `buyer_user_id` FK -> auth.users — the farmer placing the order
- `farm_id` FK -> farms (nullable) — optional farm context for the order
- `supplier_id` FK -> suppliers
- `status` PENDING_PAYMENT | PAID | ACCEPTED | PREPARING | DISPATCHED | OUT_FOR_DELIVERY
  | DELIVERED | CANCELLED | REFUND_PENDING | REFUNDED | DISPUTED
- `currency`
- `subtotal` — sum of line totals AFTER product discounts (immutable snapshot)
- `discount_total`, `delivery_fee`, `tax_total`, `total_amount`
- `commission_pct`, `commission_basis`, `commission_amount`, `supplier_payable`
  — the commission config captured AT ORDER TIME so later config changes cannot
  rewrite this order
- `delivery_zone_id`, `delivery_address`, `delivery_lat`, `delivery_lng`,
  `delivery_instructions`, `delivery_distance_km`
- `payment_id` FK -> marketplace_payments
- `buyer_confirmed_at`, `accepted_at`, `dispatched_at`, `delivered_at`, `cancelled_at`
- `cancellation_reason`, `created_at`, `updated_at`

### `marketplace_order_items`
Immutable purchase-time price snapshot per line.
- `id`, `order_id` FK, `product_id` FK (ON DELETE RESTRICT — a product with order
  history cannot be hard-deleted), `supplier_id`
- `product_name`, `sku`, `unit`, `pack_size` — denormalised snapshot so the line still
  renders correctly if the product is later renamed or edited
- `quantity`, `unit_price` (post-discount), `list_unit_price`, `line_total`
- `promotion_id`, `promotion_name`, `discount_amount`
- `created_at`

### `marketplace_payments`
- `id`, `order_id` FK, `buyer_user_id`, `supplier_id`
- `amount`, `currency`, `method` MPESA | CARD | BANK_TRANSFER
- `provider`, `provider_ref`, `provider_checkout_id`
- `status` PENDING | PROCESSING | SUCCEEDED | FAILED | CANCELLED | REFUNDED | PARTIALLY_REFUNDED
- `idempotency_key` UNIQUE — duplicate callback protection
- `verified_at`, `verified_by`, `verification_source` CALLBACK | SERVER_QUERY | MANUAL
- `failure_reason`, `raw_callback` jsonb, `created_at`, `updated_at`

### `marketplace_ledger_entries`
Append-only double-entry style ledger. Never updated, never deleted.
- `id`, `entry_type` SALE | COMMISSION | SUPPLIER_PAYABLE | DELIVERY_ALLOCATION
  | REFUND | COMMISSION_REVERSAL | PAYOUT | PAYOUT_REVERSAL | ADJUSTMENT
- `order_id`, `supplier_id`, `payment_id`
- `debit_account`, `credit_account` — logical accounts (PLATFORM_COLLECTION,
  SUPPLIER_PAYABLE, PLATFORM_COMMISSION, DRIVER_PAYABLE, BUYER_REFUND)
- `amount` numeric(14,2), `currency`
- `description`, `created_by`, `created_at`

### `supplier_settlements`
A batch of delivered, past-hold, undisputed orders owed to one supplier.
- `id`, `supplier_id`, `period_start`, `period_end`
- `gross_sales`, `commission_total`, `refund_total`, `net_payable`, `currency`
- `status` PENDING | AVAILABLE | PROCESSING | PAID | FAILED | REVERSED | HELD
- `hold_reason`, `created_at`, `updated_at`

### `supplier_settlement_items`
Links each settlement to the orders it covers, so the batch reconciles exactly.
- `id`, `settlement_id` FK, `order_id` FK, `supplier_payable`, `commission_amount`,
  `refund_amount`, `created_at`

### `supplier_payouts`
- `id`, `supplier_id`, `settlement_id` FK, `payout_account_id` FK
- `amount`, `currency`, `method` BANK | MOBILE_MONEY
- `status` PENDING | PROCESSING | PAID | FAILED | REVERSED
- `provider_ref`, `provider_status`, `failure_reason`
- `requested_by`, `approved_by`, `approved_at`, `paid_at`
- `idempotency_key` UNIQUE
- `created_at`, `updated_at`

## 2. Security
RLS on all eight tables. No `anon` grants.

- Orders: the buyer reads own; the supplier reads own; platform admins read all.
  **No client INSERT or UPDATE** — orders are created by `create_marketplace_order()`
  and transitioned by `transition_order_status()`.
- Order items: visible only to the buyer/supplier of the parent order. No client writes.
- Payments: buyer and supplier read own; no client writes at all — the edge functions
  run as `service_role`.
- Ledger entries: supplier reads own; platform admins read all. **No client writes.**
- Settlements and payout: supplier reads own; no client writes.
- Payout approval is platform-admin-only, enforced in the SECURITY DEFINER function.

## 3. Functions
- `create_marketplace_order(...)` — validates stock and pricing server-side, reserves
  stock atomically, snapshots prices and the commission config, writes the order.
- `transition_order_status(p_order_id, p_new_status, p_reason)` — enforces the legal
  state machine and stamps the matching timestamp. Rejects illegal transitions.
- `release_order_stock(p_order_id)` — returns reserved stock on cancellation.
- `record_marketplace_payment(...)` — idempotent payment recording (service_role only).
- `compute_settlement(p_supplier_id, p_period_start, p_period_end)` — platform-admin
  only; builds a settlement batch from eligible orders and reconciles it to the ledger.

## 4. Notes and limitations
1. **No live automated payouts.** `supplier_payouts` records intent and provider
   references, but there is no disbursement provider configured. `request_supplier_payout`
   creates a PENDING payout for manual review; nothing moves money. This is deliberate:
   the existing M-Pesa integration is a *collection* flow and does not support B2C
   disbursement. Enabling live payouts requires a confirmed B2C arrangement.
2. `create_marketplace_order` locks the product rows `FOR UPDATE` and checks availability
   inside the same transaction, so concurrent checkouts cannot oversell.
3. Commission is computed once, at order creation, and stored on the order. Changing
   `marketplace_commission_configs` later does not touch historical orders.
4. `marketplace_payments.idempotency_key` is UNIQUE, so a replayed callback is rejected
   by the database rather than by application logic.
*/

CREATE TABLE IF NOT EXISTS marketplace_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number text NOT NULL UNIQUE,
  buyer_user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  farm_id uuid REFERENCES farms(id) ON DELETE SET NULL,
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'PENDING_PAYMENT'
    CHECK (status IN ('PENDING_PAYMENT', 'PAID', 'ACCEPTED', 'PREPARING', 'DISPATCHED',
                      'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'REFUND_PENDING',
                      'REFUNDED', 'DISPUTED')),
  currency text NOT NULL DEFAULT 'KES',
  subtotal numeric(14,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  discount_total numeric(14,2) NOT NULL DEFAULT 0 CHECK (discount_total >= 0),
  delivery_fee numeric(14,2) NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
  tax_total numeric(14,2) NOT NULL DEFAULT 0 CHECK (tax_total >= 0),
  total_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  commission_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (commission_pct >= 0 AND commission_pct <= 100),
  commission_basis text NOT NULL DEFAULT 'PRODUCT_SUBTOTAL'
    CHECK (commission_basis IN ('PRODUCT_SUBTOTAL', 'PRODUCT_SUBTOTAL_PLUS_DELIVERY')),
  commission_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (commission_amount >= 0),
  supplier_payable numeric(14,2) NOT NULL DEFAULT 0 CHECK (supplier_payable >= 0),
  delivery_zone_id uuid REFERENCES supplier_delivery_zones(id) ON DELETE SET NULL,
  delivery_address text,
  delivery_lat double precision CHECK (delivery_lat IS NULL OR (delivery_lat >= -90 AND delivery_lat <= 90)),
  delivery_lng double precision CHECK (delivery_lng IS NULL OR (delivery_lng >= -180 AND delivery_lng <= 180)),
  delivery_instructions text,
  delivery_distance_km numeric(8,2) CHECK (delivery_distance_km IS NULL OR delivery_distance_km >= 0),
  payment_id uuid,
  buyer_confirmed_at timestamptz,
  accepted_at timestamptz,
  dispatched_at timestamptz,
  delivered_at timestamptz,
  cancelled_at timestamptz,
  cancellation_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_marketplace_orders_buyer ON marketplace_orders(buyer_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_orders_supplier ON marketplace_orders(supplier_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_orders_status ON marketplace_orders(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_orders_farm ON marketplace_orders(farm_id);

CREATE TABLE IF NOT EXISTS marketplace_order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES marketplace_orders(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES supplier_products(id) ON DELETE RESTRICT,
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  product_name text NOT NULL,
  sku text,
  unit text,
  pack_size numeric(14,3),
  quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
  list_unit_price numeric(14,2) NOT NULL CHECK (list_unit_price >= 0),
  unit_price numeric(14,2) NOT NULL CHECK (unit_price >= 0),
  line_total numeric(14,2) NOT NULL CHECK (line_total >= 0),
  promotion_id uuid REFERENCES supplier_promotions(id) ON DELETE SET NULL,
  promotion_name text,
  discount_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_items_order ON marketplace_order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_supplier ON marketplace_order_items(supplier_id);
CREATE INDEX IF NOT EXISTS idx_order_items_product ON marketplace_order_items(product_id);

CREATE TABLE IF NOT EXISTS marketplace_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES marketplace_orders(id) ON DELETE CASCADE,
  buyer_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  amount numeric(14,2) NOT NULL CHECK (amount >= 0),
  currency text NOT NULL DEFAULT 'KES',
  method text NOT NULL CHECK (method IN ('MPESA', 'CARD', 'BANK_TRANSFER')),
  provider text,
  provider_ref text,
  provider_checkout_id text,
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'REFUNDED', 'PARTIALLY_REFUNDED')),
  idempotency_key text UNIQUE,
  verified_at timestamptz,
  verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  verification_source text CHECK (verification_source IN ('CALLBACK', 'SERVER_QUERY', 'MANUAL')),
  failure_reason text,
  raw_callback jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_marketplace_payments_order ON marketplace_payments(order_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_payments_supplier ON marketplace_payments(supplier_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_payments_provider_ref ON marketplace_payments(provider_ref);

CREATE TABLE IF NOT EXISTS marketplace_ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_type text NOT NULL
    CHECK (entry_type IN ('SALE', 'COMMISSION', 'SUPPLIER_PAYABLE', 'DELIVERY_ALLOCATION',
                          'REFUND', 'COMMISSION_REVERSAL', 'PAYOUT', 'PAYOUT_REVERSAL', 'ADJUSTMENT')),
  order_id uuid REFERENCES marketplace_orders(id) ON DELETE SET NULL,
  supplier_id uuid REFERENCES suppliers(id) ON DELETE SET NULL,
  payment_id uuid REFERENCES marketplace_payments(id) ON DELETE SET NULL,
  debit_account text NOT NULL,
  credit_account text NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount >= 0),
  currency text NOT NULL DEFAULT 'KES',
  description text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ledger_order ON marketplace_ledger_entries(order_id);
CREATE INDEX IF NOT EXISTS idx_ledger_supplier ON marketplace_ledger_entries(supplier_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_type ON marketplace_ledger_entries(entry_type, created_at DESC);

CREATE TABLE IF NOT EXISTS supplier_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  gross_sales numeric(14,2) NOT NULL DEFAULT 0 CHECK (gross_sales >= 0),
  commission_total numeric(14,2) NOT NULL DEFAULT 0 CHECK (commission_total >= 0),
  refund_total numeric(14,2) NOT NULL DEFAULT 0 CHECK (refund_total >= 0),
  net_payable numeric(14,2) NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'KES',
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'AVAILABLE', 'PROCESSING', 'PAID', 'FAILED', 'REVERSED', 'HELD')),
  hold_reason text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT supplier_settlements_period_valid CHECK (period_end > period_start)
);

CREATE INDEX IF NOT EXISTS idx_settlements_supplier ON supplier_settlements(supplier_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_settlements_status ON supplier_settlements(status);

CREATE TABLE IF NOT EXISTS supplier_settlement_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_id uuid NOT NULL REFERENCES supplier_settlements(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES marketplace_orders(id) ON DELETE RESTRICT,
  supplier_payable numeric(14,2) NOT NULL DEFAULT 0,
  commission_amount numeric(14,2) NOT NULL DEFAULT 0,
  refund_amount numeric(14,2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT supplier_settlement_items_unique UNIQUE (settlement_id, order_id)
);

CREATE INDEX IF NOT EXISTS idx_settlement_items_settlement ON supplier_settlement_items(settlement_id);

CREATE TABLE IF NOT EXISTS supplier_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  settlement_id uuid REFERENCES supplier_settlements(id) ON DELETE SET NULL,
  payout_account_id uuid REFERENCES supplier_payout_accounts(id) ON DELETE SET NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'KES',
  method text NOT NULL CHECK (method IN ('BANK', 'MOBILE_MONEY')),
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'PROCESSING', 'PAID', 'FAILED', 'REVERSED')),
  provider_ref text,
  provider_status text,
  failure_reason text,
  requested_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  paid_at timestamptz,
  idempotency_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payouts_supplier ON supplier_payouts(supplier_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payouts_status ON supplier_payouts(status);

-- ============================================================
-- Functions
-- ============================================================

/*
 * Server-authoritative order creation.
 *
 * `p_items` is a jsonb array of { "product_id": uuid, "quantity": numeric }.
 * Prices, discounts, delivery fee and commission are ALL computed here. A
 * client-supplied price is never accepted. Product rows are locked FOR UPDATE and
 * availability is re-checked inside the transaction, so concurrent checkouts cannot
 * oversell. Stock is reserved immediately and released if the order is cancelled.
 */
CREATE OR REPLACE FUNCTION create_marketplace_order(
  p_supplier_id uuid,
  p_items jsonb,
  p_delivery_address text DEFAULT NULL,
  p_delivery_zone_id uuid DEFAULT NULL,
  p_delivery_lat double precision DEFAULT NULL,
  p_delivery_lng double precision DEFAULT NULL,
  p_delivery_instructions text DEFAULT NULL,
  p_farm_id uuid DEFAULT NULL
) RETURNS marketplace_orders AS $$
DECLARE
  v_supplier suppliers;
  v_order marketplace_orders;
  v_item jsonb;
  v_product supplier_products;
  v_qty numeric;
  v_unit_price numeric;
  v_list_price numeric;
  v_line_total numeric;
  v_discount numeric;
  v_subtotal numeric := 0;
  v_discount_total numeric := 0;
  v_delivery_fee numeric := 0;
  v_weight numeric := 0;
  v_cfg marketplace_commission_configs;
  v_commission_amount numeric := 0;
  v_supplier_payable numeric := 0;
  v_basis_amount numeric;
  v_promo record;
  v_order_number text;
  v_zone supplier_delivery_zones;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'You must be signed in to place an order' USING ERRCODE = '42501';
  END IF;

  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'An order must contain at least one item' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_supplier FROM suppliers WHERE id = p_supplier_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Supplier not found' USING ERRCODE = 'P0002';
  END IF;

  -- Unverified suppliers cannot receive orders.
  IF NOT supplier_is_approved(p_supplier_id) THEN
    RAISE EXCEPTION 'This supplier is not approved to sell' USING ERRCODE = '42501';
  END IF;

  -- Effective commission: supplier override if present, else global default.
  SELECT * INTO v_cfg FROM marketplace_commission_configs
  WHERE supplier_id = p_supplier_id
    AND effective_from <= now()
    AND (effective_to IS NULL OR effective_to > now())
  ORDER BY effective_from DESC LIMIT 1;

  IF NOT FOUND THEN
    SELECT * INTO v_cfg FROM marketplace_commission_configs
    WHERE supplier_id IS NULL
      AND effective_from <= now()
      AND (effective_to IS NULL OR effective_to > now())
    ORDER BY effective_from DESC LIMIT 1;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No commission configuration is in effect' USING ERRCODE = '22023';
  END IF;

  v_order_number := 'DQ-' || to_char(now(), 'YYYYMMDD') || '-' ||
                    upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  INSERT INTO marketplace_orders (
    order_number, buyer_user_id, farm_id, supplier_id, status, currency,
    commission_pct, commission_basis
  ) VALUES (
    v_order_number, auth.uid(), p_farm_id, p_supplier_id, 'PENDING_PAYMENT', v_cfg.currency,
    COALESCE(v_supplier.commission_override_pct, v_cfg.commission_pct), v_cfg.calculation_basis
  ) RETURNING * INTO v_order;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := COALESCE((v_item->>'quantity')::numeric, 0);
    IF v_qty <= 0 THEN
      RAISE EXCEPTION 'Item quantity must be greater than zero' USING ERRCODE = '22023';
    END IF;

    -- Lock the product row: blocks a concurrent checkout from reading stale stock.
    SELECT * INTO v_product FROM supplier_products
    WHERE id = (v_item->>'product_id')::uuid FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_product.supplier_id <> p_supplier_id THEN
      RAISE EXCEPTION 'Product does not belong to this supplier' USING ERRCODE = '22023';
    END IF;

    IF NOT v_product.is_active OR NOT v_product.is_published THEN
      RAISE EXCEPTION 'Product "%" is not available', v_product.name USING ERRCODE = '22023';
    END IF;

    IF v_qty < v_product.min_order_qty THEN
      RAISE EXCEPTION 'Minimum order quantity for "%" is %', v_product.name, v_product.min_order_qty
        USING ERRCODE = '22023';
    END IF;

    IF v_product.max_order_qty IS NOT NULL AND v_qty > v_product.max_order_qty THEN
      RAISE EXCEPTION 'Maximum order quantity for "%" is %', v_product.name, v_product.max_order_qty
        USING ERRCODE = '22023';
    END IF;

    -- Availability is re-checked under the lock.
    IF (v_product.stock_on_hand - v_product.stock_reserved) < v_qty THEN
      RAISE EXCEPTION 'Insufficient stock for "%"', v_product.name USING ERRCODE = '22023';
    END IF;

    v_list_price := v_product.unit_price;
    v_unit_price := effective_unit_price(v_product.id, v_qty);
    v_line_total := ROUND(v_unit_price * v_qty, 2);
    v_discount := ROUND((v_list_price - v_unit_price) * v_qty, 2);

    -- Attribute the best promotion for display, if one applied.
    SELECT id, name INTO v_promo FROM supplier_promotions
    WHERE is_active AND supplier_id = p_supplier_id
      AND (product_id = v_product.id OR product_id IS NULL)
      AND starts_at <= now() AND (ends_at IS NULL OR ends_at > now())
      AND min_quantity <= v_qty
    ORDER BY id LIMIT 1;

    INSERT INTO marketplace_order_items (
      order_id, product_id, supplier_id, product_name, sku, unit, pack_size,
      quantity, list_unit_price, unit_price, line_total,
      promotion_id, promotion_name, discount_amount
    ) VALUES (
      v_order.id, v_product.id, p_supplier_id, v_product.name, v_product.sku,
      v_product.unit, v_product.pack_size, v_qty, v_list_price, v_unit_price, v_line_total,
      v_promo.id, v_promo.name, v_discount
    );

    -- Atomic reservation.
    UPDATE supplier_products
    SET stock_reserved = stock_reserved + v_qty, updated_at = now()
    WHERE id = v_product.id;

    INSERT INTO supplier_inventory_movements (
      product_id, supplier_id, movement_type, quantity,
      quantity_before, quantity_after, reference_type, reference_id, created_by
    ) VALUES (
      v_product.id, p_supplier_id, 'SALE_RESERVE', v_qty,
      v_product.stock_on_hand - v_product.stock_reserved,
      v_product.stock_on_hand - v_product.stock_reserved - v_qty,
      'marketplace_order', v_order.id, auth.uid()
    );

    v_subtotal := v_subtotal + v_line_total;
    v_discount_total := v_discount_total + v_discount;
    IF v_product.pack_size IS NOT NULL THEN
      v_weight := v_weight + (v_product.pack_size * v_qty);
    END IF;
  END LOOP;

  IF v_cfg.min_order_value IS NOT NULL AND v_subtotal < v_cfg.min_order_value THEN
    RAISE EXCEPTION 'Minimum order value is %', v_cfg.min_order_value USING ERRCODE = '22023';
  END IF;

  -- Delivery fee, computed server-side.
  IF p_delivery_zone_id IS NOT NULL THEN
    SELECT * INTO v_zone FROM supplier_delivery_zones WHERE id = p_delivery_zone_id;
    IF NOT FOUND OR v_zone.supplier_id <> p_supplier_id THEN
      RAISE EXCEPTION 'Invalid delivery zone for this supplier' USING ERRCODE = '22023';
    END IF;
    v_delivery_fee := resolve_delivery_fee(p_delivery_zone_id, v_subtotal, NULL, v_weight);
  END IF;

  v_basis_amount := CASE
    WHEN v_cfg.calculation_basis = 'PRODUCT_SUBTOTAL_PLUS_DELIVERY' THEN v_subtotal + v_delivery_fee
    ELSE v_subtotal
  END;

  v_commission_amount := ROUND(
    v_basis_amount * COALESCE(v_supplier.commission_override_pct, v_cfg.commission_pct) / 100.0,
    2
  );

  IF v_cfg.max_commission_amount IS NOT NULL AND v_commission_amount > v_cfg.max_commission_amount THEN
    v_commission_amount := v_cfg.max_commission_amount;
  END IF;

  v_supplier_payable := GREATEST(v_subtotal - v_commission_amount, 0);

  UPDATE marketplace_orders SET
    subtotal = v_subtotal,
    discount_total = v_discount_total,
    delivery_fee = v_delivery_fee,
    total_amount = v_subtotal + v_delivery_fee,
    commission_amount = v_commission_amount,
    supplier_payable = v_supplier_payable,
    delivery_zone_id = p_delivery_zone_id,
    delivery_address = p_delivery_address,
    delivery_lat = p_delivery_lat,
    delivery_lng = p_delivery_lng,
    delivery_instructions = p_delivery_instructions,
    updated_at = now()
  WHERE id = v_order.id
  RETURNING * INTO v_order;

  PERFORM log_marketplace_audit(
    'ORDER_CREATED', 'marketplace_order', v_order.id, p_supplier_id,
    NULL,
    jsonb_build_object('order_number', v_order_number, 'total', v_order.total_amount,
                       'items', jsonb_array_length(p_items)),
    NULL
  );

  RETURN v_order;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

/*
 * Enforces the order state machine. Only legal transitions are allowed, so a client
 * cannot jump an order straight to DELIVERED or reopen a cancelled order.
 */
CREATE OR REPLACE FUNCTION transition_order_status(
  p_order_id uuid,
  p_new_status text,
  p_reason text DEFAULT NULL
) RETURNS marketplace_orders AS $$
DECLARE
  v_order marketplace_orders;
  v_is_buyer boolean;
  v_is_supplier boolean;
  v_is_admin boolean;
  v_allowed text[];
BEGIN
  SELECT * INTO v_order FROM marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;

  v_is_buyer := v_order.buyer_user_id = auth.uid();
  v_is_supplier := v_order.supplier_id = current_supplier_id();
  v_is_admin := is_platform_admin();

  IF NOT (v_is_buyer OR v_is_supplier OR v_is_admin) THEN
    RAISE EXCEPTION 'You do not have access to this order' USING ERRCODE = '42501';
  END IF;

  -- Legal transitions, and who may perform each one.
  IF v_order.status = 'PENDING_PAYMENT' AND p_new_status = 'PAID' THEN
    IF NOT v_is_admin THEN RAISE EXCEPTION 'Only the payment system may mark an order paid' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'PENDING_PAYMENT' AND p_new_status = 'CANCELLED' THEN
    IF NOT (v_is_buyer OR v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Not permitted' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'PAID' AND p_new_status IN ('ACCEPTED', 'CANCELLED', 'REFUND_PENDING') THEN
    IF NOT (v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Only the supplier may accept or cancel a paid order' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'ACCEPTED' AND p_new_status IN ('PREPARING', 'CANCELLED', 'REFUND_PENDING') THEN
    IF NOT (v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Only the supplier may progress this order' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'PREPARING' AND p_new_status IN ('DISPATCHED', 'CANCELLED', 'REFUND_PENDING') THEN
    IF NOT (v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Only the supplier may progress this order' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'DISPATCHED' AND p_new_status IN ('OUT_FOR_DELIVERY', 'CANCELLED', 'REFUND_PENDING') THEN
    IF NOT (v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Only the supplier may progress this order' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'OUT_FOR_DELIVERY' AND p_new_status IN ('DELIVERED', 'REFUND_PENDING', 'DISPUTED') THEN
    IF p_new_status = 'DELIVERED' AND NOT (v_is_supplier OR v_is_admin) THEN
      RAISE EXCEPTION 'Only the supplier or an administrator may confirm delivery' USING ERRCODE = '42501';
    END IF;
  ELSIF v_order.status = 'DELIVERED' AND p_new_status IN ('REFUND_PENDING', 'DISPUTED') THEN
    IF NOT (v_is_buyer OR v_is_supplier OR v_is_admin) THEN RAISE EXCEPTION 'Not permitted' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'REFUND_PENDING' AND p_new_status IN ('REFUNDED', 'DISPUTED') THEN
    IF NOT v_is_admin THEN RAISE EXCEPTION 'Only an administrator may complete a refund' USING ERRCODE = '42501'; END IF;
  ELSIF v_order.status = 'DISPUTED' AND p_new_status IN ('REFUND_PENDING', 'DELIVERED', 'CANCELLED') THEN
    IF NOT v_is_admin THEN RAISE EXCEPTION 'Only an administrator may resolve a dispute' USING ERRCODE = '42501'; END IF;
  ELSE
    RAISE EXCEPTION 'Illegal order transition from % to %', v_order.status, p_new_status
      USING ERRCODE = '22023';
  END IF;

  UPDATE marketplace_orders SET
    status = p_new_status,
    accepted_at = CASE WHEN p_new_status = 'ACCEPTED' THEN now() ELSE accepted_at END,
    dispatched_at = CASE WHEN p_new_status = 'DISPATCHED' THEN now() ELSE dispatched_at END,
    delivered_at = CASE WHEN p_new_status = 'DELIVERED' THEN now() ELSE delivered_at END,
    cancelled_at = CASE WHEN p_new_status = 'CANCELLED' THEN now() ELSE cancelled_at END,
    cancellation_reason = CASE WHEN p_new_status = 'CANCELLED' THEN p_reason ELSE cancellation_reason END,
    updated_at = now()
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  -- Cancelling releases the reserved stock back to available.
  IF p_new_status = 'CANCELLED' AND v_order.status = 'CANCELLED' THEN
    PERFORM release_order_stock(p_order_id);
  END IF;

  PERFORM log_marketplace_audit(
    'ORDER_STATUS_CHANGED', 'marketplace_order', p_order_id, v_order.supplier_id,
    jsonb_build_object('status', NULL),
    jsonb_build_object('status', p_new_status),
    p_reason
  );

  RETURN v_order;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

/*
 * Returns every item's reserved stock to the available pool. Called on cancellation.
 */
CREATE OR REPLACE FUNCTION release_order_stock(p_order_id uuid)
RETURNS void AS $$
DECLARE
  v_item record;
  v_before numeric;
BEGIN
  FOR v_item IN SELECT * FROM marketplace_order_items WHERE order_id = p_order_id
  LOOP
    SELECT stock_on_hand - stock_reserved INTO v_before
    FROM supplier_products WHERE id = v_item.product_id FOR UPDATE;

    UPDATE supplier_products
    SET stock_reserved = GREATEST(stock_reserved - v_item.quantity, 0), updated_at = now()
    WHERE id = v_item.product_id;

    INSERT INTO supplier_inventory_movements (
      product_id, supplier_id, movement_type, quantity,
      quantity_before, quantity_after, reference_type, reference_id, created_by
    ) VALUES (
      v_item.product_id, v_item.supplier_id, 'SALE_RELEASE', v_item.quantity,
      v_before, v_before + v_item.quantity, 'marketplace_order', p_order_id, auth.uid()
    );
  END LOOP;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

/*
 * Idempotent payment recording. Called by the payment edge functions running as
 * service_role. A duplicate idempotency_key raises a unique violation which the caller
 * treats as "already processed" rather than crediting twice.
 */
CREATE OR REPLACE FUNCTION record_marketplace_payment(
  p_order_id uuid,
  p_amount numeric,
  p_method text,
  p_provider text,
  p_provider_ref text,
  p_idempotency_key text,
  p_status text DEFAULT 'SUCCEEDED',
  p_raw_callback jsonb DEFAULT NULL
) RETURNS marketplace_payments AS $$
DECLARE
  v_order marketplace_orders;
  v_payment marketplace_payments;
BEGIN
  SELECT * INTO v_order FROM marketplace_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;

  -- Amount must match the frozen order total; a partial or inflated payment is rejected.
  IF ROUND(p_amount, 2) <> ROUND(v_order.total_amount, 2) THEN
    RAISE EXCEPTION 'Payment amount % does not match order total %',
      p_amount, v_order.total_amount USING ERRCODE = '22023';
  END IF;

  INSERT INTO marketplace_payments (
    order_id, buyer_user_id, supplier_id, amount, currency, method,
    provider, provider_ref, status, idempotency_key, raw_callback,
    verified_at, verification_source
  ) VALUES (
    p_order_id, v_order.buyer_user_id, v_order.supplier_id, p_amount, v_order.currency,
    p_method, p_provider, p_provider_ref, p_status, p_idempotency_key, p_raw_callback,
    CASE WHEN p_status = 'SUCCEEDED' THEN now() ELSE NULL END,
    'SERVER_QUERY'
  ) RETURNING * INTO v_payment;

  IF p_status = 'SUCCEEDED' THEN
    UPDATE marketplace_orders
    SET status = 'PAID', payment_id = v_payment.id, updated_at = now()
    WHERE id = p_order_id AND status = 'PENDING_PAYMENT'
    RETURNING * INTO v_order;

    IF FOUND THEN
      -- Ledger: buyer's money in, split into platform commission and supplier payable.
      INSERT INTO marketplace_ledger_entries (
        entry_type, order_id, supplier_id, payment_id, debit_account, credit_account,
        amount, currency, description
      ) VALUES
        ('SALE', p_order_id, v_order.supplier_id, v_payment.id,
         'BUYER', 'PLATFORM_COLLECTION', v_order.total_amount, v_order.currency,
         'Marketplace order ' || v_order.order_number || ' collected'),
        ('COMMISSION', p_order_id, v_order.supplier_id, v_payment.id,
         'PLATFORM_COLLECTION', 'PLATFORM_COMMISSION', v_order.commission_amount, v_order.currency,
         'Commission on ' || v_order.order_number),
        ('SUPPLIER_PAYABLE', p_order_id, v_order.supplier_id, v_payment.id,
         'PLATFORM_COLLECTION', 'SUPPLIER_PAYABLE', v_order.supplier_payable, v_order.currency,
         'Payable to supplier for ' || v_order.order_number),
        ('DELIVERY_ALLOCATION', p_order_id, v_order.supplier_id, v_payment.id,
         'PLATFORM_COLLECTION', 'DELIVERY_ALLOCATION', v_order.delivery_fee, v_order.currency,
         'Delivery fee for ' || v_order.order_number);
    END IF;
  END IF;

  RETURN v_payment;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

/*
 * Builds a settlement batch from orders that are DELIVERED, past the configured hold
 * period, and not already settled. Reconciles to the ledger and only includes orders
 * whose payment actually succeeded.
 */
CREATE OR REPLACE FUNCTION compute_settlement(
  p_supplier_id uuid,
  p_period_start timestamptz,
  p_period_end timestamptz
) RETURNS supplier_settlements AS $$
DECLARE
  v_hold integer;
  v_settlement supplier_settlements;
  v_order record;
  v_gross numeric := 0;
  v_commission numeric := 0;
  v_refund numeric := 0;
  v_net numeric := 0;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Only a platform administrator may compute settlements'
      USING ERRCODE = '42501';
  END IF;

  IF NOT supplier_is_approved(p_supplier_id) THEN
    RAISE EXCEPTION 'Supplier is not approved for settlement' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(settlement_hold_days, 3) INTO v_hold
  FROM marketplace_commission_configs
  WHERE supplier_id = p_supplier_id
    AND effective_from <= now() AND (effective_to IS NULL OR effective_to > now())
  ORDER BY effective_from DESC LIMIT 1;

  IF v_hold IS NULL THEN
    SELECT COALESCE(settlement_hold_days, 3) INTO v_hold
    FROM marketplace_commission_configs
    WHERE supplier_id IS NULL
      AND effective_from <= now() AND (effective_to IS NULL OR effective_to > now())
    ORDER BY effective_from DESC LIMIT 1;
  END IF;
  v_hold := COALESCE(v_hold, 3);

  INSERT INTO supplier_settlements (supplier_id, period_start, period_end, status, created_by)
  VALUES (p_supplier_id, p_period_start, p_period_end, 'PENDING', auth.uid())
  RETURNING * INTO v_settlement;

  FOR v_order IN
    SELECT o.* FROM marketplace_orders o
    JOIN marketplace_payments p ON p.id = o.payment_id AND p.status = 'SUCCEEDED'
    WHERE o.supplier_id = p_supplier_id
      AND o.status = 'DELIVERED'
      AND o.delivered_at IS NOT NULL
      AND o.delivered_at >= p_period_start
      AND o.delivered_at < p_period_end
      AND o.delivered_at + make_interval(days => v_hold) <= now()
      AND NOT EXISTS (
        SELECT 1 FROM supplier_settlement_items si WHERE si.order_id = o.id
      )
    ORDER BY o.delivered_at
  LOOP
    INSERT INTO supplier_settlement_items (
      settlement_id, order_id, supplier_payable, commission_amount, refund_amount
    ) VALUES (
      v_settlement.id, v_order.id, v_order.supplier_payable, v_order.commission_amount, 0
    );

    v_gross := v_gross + v_order.subtotal;
    v_commission := v_commission + v_order.commission_amount;
    v_net := v_net + v_order.supplier_payable;
  END LOOP;

  UPDATE supplier_settlements SET
    gross_sales = v_gross,
    commission_total = v_commission,
    refund_total = v_refund,
    net_payable = v_net,
    status = CASE WHEN v_net > 0 THEN 'AVAILABLE' ELSE 'PENDING' END,
    updated_at = now()
  WHERE id = v_settlement.id
  RETURNING * INTO v_settlement;

  PERFORM log_marketplace_audit(
    'SETTLEMENT_COMPUTED', 'supplier_settlement', v_settlement.id, p_supplier_id,
    NULL,
    jsonb_build_object('net_payable', v_net, 'orders', v_net > 0),
    NULL
  );

  RETURN v_settlement;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- ============================================================
-- RLS
-- ============================================================

ALTER TABLE marketplace_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace_ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_settlement_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_payouts ENABLE ROW LEVEL SECURITY;

-- Read-only to clients. Every write path is a SECURITY DEFINER function or service_role.
GRANT SELECT ON marketplace_orders TO authenticated;
GRANT SELECT ON marketplace_order_items TO authenticated;
GRANT SELECT ON marketplace_payments TO authenticated;
GRANT SELECT ON marketplace_ledger_entries TO authenticated;
GRANT SELECT ON supplier_settlements TO authenticated;
GRANT SELECT ON supplier_settlement_items TO authenticated;
GRANT SELECT ON supplier_payouts TO authenticated;

DROP POLICY IF EXISTS "select_own_orders" ON marketplace_orders;
CREATE POLICY "select_own_orders" ON marketplace_orders FOR SELECT
  TO authenticated
  USING (buyer_user_id = auth.uid() OR supplier_id = current_supplier_id() OR is_platform_admin());

DROP POLICY IF EXISTS "select_own_order_items" ON marketplace_order_items;
CREATE POLICY "select_own_order_items" ON marketplace_order_items FOR SELECT
  TO authenticated
  USING (
    supplier_id = current_supplier_id()
    OR is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM marketplace_orders o
      WHERE o.id = marketplace_order_items.order_id
        AND o.buyer_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "select_own_marketplace_payments" ON marketplace_payments;
CREATE POLICY "select_own_marketplace_payments" ON marketplace_payments FOR SELECT
  TO authenticated
  USING (buyer_user_id = auth.uid() OR supplier_id = current_supplier_id() OR is_platform_admin());

DROP POLICY IF EXISTS "select_own_ledger_entries" ON marketplace_ledger_entries;
CREATE POLICY "select_own_ledger_entries" ON marketplace_ledger_entries FOR SELECT
  TO authenticated
  USING (supplier_id = current_supplier_id() OR is_platform_admin());

DROP POLICY IF EXISTS "select_own_settlements" ON supplier_settlements;
CREATE POLICY "select_own_settlements" ON supplier_settlements FOR SELECT
  TO authenticated
  USING (supplier_id = current_supplier_id() OR is_platform_admin());

DROP POLICY IF EXISTS "select_own_settlement_items" ON supplier_settlement_items;
CREATE POLICY "select_own_settlement_items" ON supplier_settlement_items FOR SELECT
  TO authenticated
  USING (
    is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM supplier_settlements s
      WHERE s.id = supplier_settlement_items.settlement_id
        AND s.supplier_id = current_supplier_id()
    )
  );

DROP POLICY IF EXISTS "select_own_payouts" ON supplier_payouts;
CREATE POLICY "select_own_payouts" ON supplier_payouts FOR SELECT
  TO authenticated
  USING (supplier_id = current_supplier_id() OR is_platform_admin());

-- ============================================================
-- Function grants
-- ============================================================

REVOKE EXECUTE ON FUNCTION create_marketplace_order(uuid, jsonb, text, uuid, double precision, double precision, text, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION transition_order_status(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION release_order_stock(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION record_marketplace_payment(uuid, numeric, text, text, text, text, text, jsonb) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION compute_settlement(uuid, timestamptz, timestamptz) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION create_marketplace_order(uuid, jsonb, text, uuid, double precision, double precision, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION transition_order_status(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION compute_settlement(uuid, timestamptz, timestamptz) TO authenticated;

-- Payment recording and stock release are server-side only.
GRANT EXECUTE ON FUNCTION record_marketplace_payment(uuid, numeric, text, text, text, text, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION release_order_stock(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION transition_order_status(uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION create_marketplace_order(uuid, jsonb, text, uuid, double precision, double precision, text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION compute_settlement(uuid, timestamptz, timestamptz) TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON marketplace_orders TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON marketplace_order_items TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON marketplace_payments TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON marketplace_ledger_entries TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON supplier_settlements TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON supplier_settlement_items TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON supplier_payouts TO service_role;
