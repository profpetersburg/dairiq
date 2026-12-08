ALTER TABLE public.supplier_products
  ADD COLUMN IF NOT EXISTS unit_weight_kg numeric(12,3),
  ADD COLUMN IF NOT EXISTS unit_volume_litres numeric(12,3);

ALTER TABLE public.marketplace_order_items
  ADD COLUMN IF NOT EXISTS unit_weight_kg_snapshot numeric(12,3),
  ADD COLUMN IF NOT EXISTS unit_volume_litres_snapshot numeric(12,3);

ALTER TABLE public.marketplace_orders
  ADD COLUMN IF NOT EXISTS selected_vehicle_type text,
  ADD COLUMN IF NOT EXISTS delivery_weight_kg numeric(12,3),
  ADD COLUMN IF NOT EXISTS delivery_volume_litres numeric(12,3);

ALTER TABLE public.marketplace_driver_pricing_rules
  ADD COLUMN IF NOT EXISTS max_load_kg numeric(12,3),
  ADD COLUMN IF NOT EXISTS max_volume_litres numeric(12,3);

ALTER TABLE public.supplier_products
  ADD CONSTRAINT supplier_products_unit_weight_kg_nonnegative
    CHECK (unit_weight_kg IS NULL OR unit_weight_kg > 0) NOT VALID,
  ADD CONSTRAINT supplier_products_unit_volume_litres_nonnegative
    CHECK (unit_volume_litres IS NULL OR unit_volume_litres > 0) NOT VALID;

ALTER TABLE public.marketplace_driver_pricing_rules
  ADD CONSTRAINT marketplace_driver_pricing_rules_capacity_positive
    CHECK ((max_load_kg IS NULL OR max_load_kg > 0)
       AND (max_volume_litres IS NULL OR max_volume_litres > 0)) NOT VALID;

ALTER TABLE public.marketplace_orders
  ADD CONSTRAINT marketplace_orders_selected_vehicle_type_valid
    CHECK (selected_vehicle_type IS NULL OR selected_vehicle_type IN ('BICYCLE','MOTORBIKE','PICKUP','VAN','LORRY','OTHER')) NOT VALID;

COMMENT ON COLUMN public.supplier_products.unit_weight_kg IS 'Net weight in kilograms of one sellable unit/pack for delivery capacity calculations; must be explicitly maintained.';
COMMENT ON COLUMN public.supplier_products.unit_volume_litres IS 'Occupied volume in litres of one sellable unit/pack for delivery capacity calculations; must be explicitly maintained for bulky goods.';
COMMENT ON COLUMN public.marketplace_driver_pricing_rules.max_load_kg IS 'Maximum centrally configured vehicle payload in kilograms.';
COMMENT ON COLUMN public.marketplace_driver_pricing_rules.max_volume_litres IS 'Maximum centrally configured usable cargo volume in litres.';
COMMENT ON COLUMN public.marketplace_orders.selected_vehicle_type IS 'Vehicle class selected by the buyer at checkout and locked to the order.';
