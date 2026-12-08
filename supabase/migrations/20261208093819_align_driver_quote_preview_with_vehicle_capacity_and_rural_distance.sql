CREATE OR REPLACE FUNCTION public.preview_driver_delivery_quote(p_order_id uuid,p_driver_id uuid,p_distance_km numeric)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE
 v_supplier_id uuid:=public.current_supplier_id(); v_order public.marketplace_orders%ROWTYPE;
 v_driver public.delivery_drivers%ROWTYPE; v_rule public.marketplace_driver_pricing_rules%ROWTYPE;
 v_is_rural boolean:=false; v_multiplier numeric:=1; v_billable numeric; v_return_km numeric;
 v_distance_fee numeric; v_quote numeric; v_capacity numeric;
BEGIN
 IF v_supplier_id IS NULL THEN RAISE EXCEPTION 'Only a supplier may preview a delivery quote' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_order FROM public.marketplace_orders WHERE id=p_order_id AND supplier_id=v_supplier_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Order not found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO v_driver FROM public.delivery_drivers WHERE id=p_driver_id;
 IF NOT FOUND OR v_driver.verification_status<>'VERIFIED' OR NOT v_driver.is_active THEN RAISE EXCEPTION 'Driver is not verified and active' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.supplier_driver_relationships WHERE supplier_id=v_supplier_id AND driver_id=p_driver_id AND status='ACTIVE') THEN RAISE EXCEPTION 'Driver is not linked to this supplier' USING ERRCODE='42501'; END IF;
 IF v_order.selected_vehicle_type IS NOT NULL AND v_order.selected_vehicle_type<>v_driver.vehicle_type THEN RAISE EXCEPTION 'Driver vehicle does not match the buyer-selected vehicle' USING ERRCODE='22023'; END IF;
 IF p_distance_km IS NULL OR p_distance_km<=0 OR p_distance_km>1000 THEN RAISE EXCEPTION 'Enter a valid road distance between 0 and 1,000 km' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_rule FROM public.marketplace_driver_pricing_rules WHERE vehicle_type=v_driver.vehicle_type AND is_active=true;
 IF NOT FOUND THEN RAISE EXCEPTION 'No active pricing for this vehicle type' USING ERRCODE='22023'; END IF;
 IF v_order.selected_vehicle_type IS NOT NULL THEN
  IF v_rule.max_load_kg IS NULL THEN RAISE EXCEPTION 'Vehicle payload capacity is not configured' USING ERRCODE='22023'; END IF;
  v_capacity:=CASE WHEN v_driver.vehicle_capacity_kg IS NULL THEN v_rule.max_load_kg ELSE LEAST(v_rule.max_load_kg,v_driver.vehicle_capacity_kg) END;
  IF v_order.delivery_weight_kg IS NULL OR v_order.delivery_weight_kg>v_capacity THEN RAISE EXCEPTION 'Driver vehicle cannot safely carry this order weight' USING ERRCODE='22023'; END IF;
  IF v_rule.max_volume_litres IS NOT NULL AND (v_order.delivery_volume_litres IS NULL OR v_order.delivery_volume_litres>v_rule.max_volume_litres) THEN RAISE EXCEPTION 'Driver vehicle does not have sufficient cargo volume' USING ERRCODE='22023'; END IF;
 END IF;
 v_is_rural:=p_distance_km>20; v_multiplier:=CASE WHEN v_is_rural THEN v_rule.rural_return_multiplier ELSE 1 END;
 v_billable:=ROUND(p_distance_km*v_multiplier,3); v_return_km:=GREATEST(v_billable-p_distance_km,0);
 v_distance_fee:=ROUND(v_billable*v_rule.per_km_rate,2); v_quote:=GREATEST(v_rule.minimum_fee,ROUND(v_rule.base_fee+v_distance_fee,2));
 RETURN jsonb_build_object('vehicle_type',v_driver.vehicle_type,'base_fee',v_rule.base_fee,'per_km_rate',v_rule.per_km_rate,
  'minimum_fee',v_rule.minimum_fee,'outbound_distance_km',p_distance_km,'billable_distance_km',v_billable,
  'rural_return_km',v_return_km,'rural_return_multiplier',v_multiplier,'is_rural',v_is_rural,
  'distance_fee',v_distance_fee,'fee_to_driver',v_quote,'currency',COALESCE(v_order.currency,'KES'));
END; $$;
