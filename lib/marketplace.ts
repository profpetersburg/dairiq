import { supabase } from '@/lib/supabase';
import { mapDriverQueueContacts } from './marketplace-phone';
import { LIVESTOCK_CATEGORIES } from './marketplace-livestock';

export type SupplierStatus =
  | 'DRAFT'
  | 'PENDING_VERIFICATION'
  | 'APPROVED'
  | 'REJECTED'
  | 'SUSPENDED'
  | 'EXPIRED';

export type OrderStatus =
  | 'PENDING_PAYMENT'
  | 'PAID'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'DISPATCHED'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'REFUND_PENDING'
  | 'REFUNDED'
  | 'DISPUTED';

export type PayoutMethod = 'BANK' | 'MOBILE_MONEY';
export type PayoutAccountStatus = 'PENDING_VERIFICATION' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED';
export type KycDocumentType =
  | 'NATIONAL_ID'
  | 'PASSPORT'
  | 'BUSINESS_REGISTRATION'
  | 'TAX_CERTIFICATE'
  | 'TRADE_LICENCE'
  | 'BANK_STATEMENT'
  | 'PROOF_OF_ADDRESS'
  | 'OTHER';

export type Supplier = {
  id: string;
  user_id: string;
  supplier_type: 'INDIVIDUAL' | 'BUSINESS';
  legal_name: string;
  trading_name: string | null;
  contact_person: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  physical_address: string | null;
  location_lat: number | null;
  location_lng: number | null;
  marketplace_delivery_enabled: boolean;
  country: string | null;
  county: string | null;
  town: string | null;
  registration_number: string | null;
  tax_pin: string | null;
  status: SupplierStatus;
  status_reason: string | null;
  verification_expires_at: string | null;
  terms_accepted_at: string | null;
  commission_override_pct: number | null;
  created_at: string;
};

export type CatalogueProduct = {
  id: string;
  supplier_id: string;
  name: string;
  description: string | null;
  category: string | null;
  brand: string | null;
  sku: string | null;
  unit: string;
  pack_size: number | null;
  pack_size_unit: string | null;
  unit_weight_kg: number | null;
  unit_volume_litres: number | null;
  currency: string;
  unit_price: number;
  effective_price: number;
  stock_available: number;
  min_order_qty: number | null;
  max_order_qty: number | null;
  image_path: string | null;
  supplier_name: string | null;
  supplier_county: string | null;
  supplier_town: string | null;
  supplier_since: string | null;
  supplier_rating_avg: number | null;
  supplier_rating_count: number;
};

export type SupplierProduct = {
  id: string;
  name: string;
  description: string | null;
  category: string | null;
  brand: string | null;
  sku: string | null;
  unit: string;
  pack_size: number | null;
  pack_size_unit: string | null;
  unit_weight_kg: number | null;
  unit_volume_litres: number | null;
  currency: string;
  unit_price: number;
  effective_price: number;
  image_path: string | null;
  stock_on_hand: number;
  stock_reserved: number;
  stock_available: number;
  low_stock_threshold: number | null;
  min_order_qty: number | null;
  max_order_qty: number | null;
  is_active: boolean;
  is_published: boolean;
  created_at: string;
};

export type MarketplaceOrder = {
  livestock_reserved_until?: string | null;
  livestock_arrival_at?: string | null;
  livestock_inspected_at?: string | null;
  delivery_contact_phone?: string | null;
  id: string;
  order_number: string;
  buyer_user_id: string;
  farm_id: string | null;
  supplier_id: string;
  status: OrderStatus;
  currency: string;
  subtotal: number;
  discount_total: number;
  delivery_fee: number;
  fulfilment_method: 'DELIVERY' | 'COLLECTION';
  selected_vehicle_type: string | null;
  selected_driver_id?: string | null;
  delivery_weight_kg: number | null;
  delivery_volume_litres: number | null;
  delivery_distance_km: number | null;
  tax_total: number;
  total_amount: number;
  commission_amount: number;
  supplier_payable: number;
  delivery_address: string | null;
  delivery_instructions: string | null;
  delivery_lat: number | null;
  delivery_lng: number | null;
  payment_id: string | null;
  created_at: string;
  accepted_at: string | null;
  dispatched_at: string | null;
  delivered_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  updated_at: string;
  refund_amount: number | null;
  refunded_at: string | null;
  refund_reason: string | null;
  dispute_reason: string | null;
  disputed_at: string | null;
  dispute_resolved_at: string | null;
  dispute_resolved_by: string | null;
  dispute_resolution: string | null;
};

export type OrderItem = {
  id: string;
  order_id: string;
  product_id: string | null;
  product_name: string;
  sku: string | null;
  unit: string | null;
  pack_size: number | null;
  quantity: number;
  list_unit_price: number;
  unit_price: number;
  line_total: number;
  promotion_name: string | null;
  discount_amount: number;
};

export type DeliveryZone = {
  id: string;
  supplier_id: string;
  name: string;
  pricing_mode: string;
  flat_fee: number | null;
  free_delivery_threshold: number | null;
  min_order_value: number | null;
  estimated_days_min: number | null;
  estimated_days_max: number | null;
  is_active: boolean;
  is_rural?: boolean;
  order_value_rules?: { min_value?: number; fee?: number }[] | null;
  weight_bands?: { max_kg?: number; fee?: number }[] | null;
  distance_bands?: { max_km?: number; fee?: number }[] | null;
};

export type PaymentRecord = {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  method: string;
  provider: string | null;
  provider_ref: string | null;
  status: string;
  verified_at: string | null;
  created_at: string;
};

export type Settlement = {
  id: string;
  supplier_id: string;
  period_start: string;
  period_end: string;
  gross_sales: number;
  commission_total: number;
  refund_total: number;
  net_payable: number;
  currency: string;
  status: string;
  hold_reason: string | null;
  created_at: string;
};

export type PayoutRecord = {
  id: string;
  supplier_id: string;
  settlement_id: string | null;
  amount: number;
  currency: string;
  method: string;
  status: string;
  provider_ref: string | null;
  failure_reason: string | null;
  created_at: string;
  paid_at: string | null;
};

export type PayoutAccount = {
  id: string;
  supplier_id: string;
  method: PayoutMethod;
  account_holder_name: string;
  bank_name: string | null;
  bank_branch: string | null;
  account_number_masked: string | null;
  account_number_last4: string | null;
  mobile_provider: string | null;
  mobile_number_masked: string | null;
  currency: string;
  status: PayoutAccountStatus;
  is_default: boolean;
  verified_at: string | null;
  created_at: string;
};

export type KycDocument = {
  id: string;
  supplier_id: string;
  document_type: KycDocumentType;
  storage_path: string;
  file_name: string;
  mime_type: string | null;
  file_size_bytes: number | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  review_notes: string | null;
  created_at: string;
};

export type CommissionConfig = {
  id: string;
  commission_pct: number;
  calculation_basis: string;
  supplier_id: string | null;
  effective_from: string;
  effective_to: string | null;
  currency: string;
  rounding_mode: string;
  rounding_dp: number;
  min_order_value: number | null;
  max_commission_amount: number | null;
  refund_commission_policy: string;
  settlement_hold_days: number;
  created_by: string | null;
  reason: string | null;
  created_at: string;
};

export type AuditEvent = {
  id: string;
  actor_user_id: string | null;
  actor_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  supplier_id: string | null;
  previous_value: unknown;
  new_value: unknown;
  reason: string | null;
  created_at: string;
};

export type InventoryMovement = {
  id: string;
  product_id: string;
  movement_type: string;
  quantity: number;
  quantity_before: number | null;
  quantity_after: number | null;
  reason: string | null;
  created_at: string;
};

export const PRODUCT_CATEGORIES = [
  'Animal Feed',
  'Veterinary Drugs',
  'Vaccines',
  'AI & Breeding',
  'Milking Equipment',
  'Farm Equipment',
  'Mineral Supplements',
  'Seeds & Fodder',
  'Dairy Hygiene',
  ...LIVESTOCK_CATEGORIES,
  'Other',
] as const;

export const KYC_DOCUMENT_TYPES: KycDocumentType[] = [
  'NATIONAL_ID',
  'PASSPORT',
  'BUSINESS_REGISTRATION',
  'TAX_CERTIFICATE',
  'TRADE_LICENCE',
  'BANK_STATEMENT',
  'PROOF_OF_ADDRESS',
  'OTHER',
];

/** Statuses a supplier may still advance an order into, keyed by current status. */
export const SUPPLIER_NEXT_STATUS: Partial<Record<OrderStatus, OrderStatus>> = {
  PAID: 'ACCEPTED',
  ACCEPTED: 'PREPARING',
  PREPARING: 'DISPATCHED',
};

/** The statuses a buyer may cancel from, matching transition_order_status. */
export const BUYER_CANCELLABLE: OrderStatus[] = ['PENDING_PAYMENT'];

/** The statuses a buyer may raise a dispute from. */
export const BUYER_DISPUTABLE: OrderStatus[] = ['DELIVERED'];

export function formatMoney(amount: number | null | undefined, currency = 'KES'): string {
  const value = Number(amount ?? 0);
  return `${currency} ${value.toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatQuantity(amount: number | null | undefined): string {
  const value = Number(amount ?? 0);
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  return new Date(value).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function orderStatusTone(status: OrderStatus): string {
  switch (status) {
    case 'DELIVERED':
      return 'border-leaf-200 bg-leaf-50 text-leaf-700';
    case 'CANCELLED':
    case 'REFUNDED':
      return 'border-border bg-muted text-muted-foreground';
    case 'DISPUTED':
      return 'border-danger-500/25 bg-danger-50 text-danger-700';
    case 'REFUND_PENDING':
    case 'PENDING_PAYMENT':
      return 'border-gold-500/30 bg-gold-50 text-gold-700';
    default:
      return 'border-brand-200 bg-brand-50 text-brand-700';
  }
}

export function supplierStatusTone(status: SupplierStatus): string {
  switch (status) {
    case 'APPROVED':
      return 'border-leaf-200 bg-leaf-50 text-leaf-700';
    case 'REJECTED':
    case 'SUSPENDED':
      return 'border-danger-500/25 bg-danger-50 text-danger-700';
    case 'PENDING_VERIFICATION':
      return 'border-gold-500/30 bg-gold-50 text-gold-700';
    default:
      return 'border-border bg-muted text-muted-foreground';
  }
}

export function stockState(product: {
  stock_available: number;
  low_stock_threshold?: number | null;
}): 'out' | 'low' | 'ok' {
  if (product.stock_available <= 0) return 'out';
  const threshold = product.low_stock_threshold ?? 0;
  if (threshold > 0 && product.stock_available <= threshold) return 'low';
  return 'ok';
}

/**
 * Quantity limits for a product's stepper: the supplier's minimum and maximum
 * order quantities, capped by what is actually in stock, with the pack size as
 * the step when the product is sold in packs.
 */
export function orderBounds(product: {
  pack_size?: number | null;
  min_order_qty?: number | null;
  max_order_qty?: number | null;
  stock_available: number;
}): { min: number; max: number; step: number } {
  const min = product.min_order_qty && product.min_order_qty > 0 ? product.min_order_qty : 1;
  const cap =
    product.max_order_qty && product.max_order_qty > 0
      ? product.max_order_qty
      : Number.POSITIVE_INFINITY;
  const stock =
    product.stock_available > 0 ? product.stock_available : Number.POSITIVE_INFINITY;
  const step = product.pack_size && product.pack_size > 0 ? product.pack_size : 1;
  return { min, max: Math.min(cap, stock), step };
}

/** Public URL for a product image, or null when the product has no image. */
export function productImageUrl(imagePath: string | null): string | null {
  if (!imagePath) return null;
  return supabase.storage.from('marketplace-products').getPublicUrl(imagePath).data.publicUrl;
}

export type DriverKycDocument = {
  id: string;
  driver_id: string;
  document_type: 'national-id-front' | 'national-id-back' | 'driving-licence' | 'vehicle-logbook' | 'vehicle-photo' | 'driver-selfie';
  storage_path: string;
  created_at: string;
};

export async function fetchDriverKycDocuments(driverId: string): Promise<DriverKycDocument[]> {
  const { data, error } = await supabase
    .from('driver_kyc_documents')
    .select('id, driver_id, document_type, storage_path, created_at')
    .eq('driver_id', driverId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as DriverKycDocument[];
}

export async function driverKycDocumentUrl(storagePath: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from('driver-kyc').createSignedUrl(storagePath, 120);
  if (error) return null;
  return data?.signedUrl ?? null;
}

/** Short-lived signed URL for a private KYC document. */
export async function kycDocumentUrl(storagePath: string): Promise<string | null> {
  const { data, error } = await supabase.storage
    .from('supplier-kyc')
    .createSignedUrl(storagePath, 120);
  if (error) return null;
  return data?.signedUrl ?? null;
}

export type BrowseParams = {
  search?: string;
  category?: string;
  supplierId?: string;
  productId?: string;
  sort?: 'relevance' | 'price_asc' | 'price_desc' | 'newest';
  limit?: number;
  offset?: number;
};

export async function browseProducts(params: BrowseParams = {}): Promise<CatalogueProduct[]> {
  const { data, error } = await supabase.rpc('marketplace_browse_products', {
    p_search: params.search ?? null,
    p_category: params.category ?? null,
    p_supplier_id: params.supplierId ?? null,
    p_product_id: params.productId ?? null,
    p_sort: params.sort ?? 'relevance',
    p_limit: params.limit ?? 24,
    p_offset: params.offset ?? 0,
  });
  if (error) throw error;
  return (data ?? []) as CatalogueProduct[];
}

export async function fetchSupplierCatalogue(): Promise<SupplierProduct[]> {
  const { data, error } = await supabase.rpc('supplier_catalogue_with_dimensions');
  if (error) throw error;
  return (data ?? []) as SupplierProduct[];
}

export async function fetchMySupplier(): Promise<Supplier | null> {
  const { data, error } = await supabase
    .from('suppliers')
    .select('*')
    .maybeSingle();
  if (error) throw error;
  return (data as Supplier) ?? null;
}

export async function fetchSupplierOrders(supplierId: string): Promise<MarketplaceOrder[]> {
  const { data, error } = await supabase
    .from('marketplace_orders')
    .select('*')
    .eq('supplier_id', supplierId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as MarketplaceOrder[];
}

export async function fetchMyOrders(buyerUserId: string): Promise<MarketplaceOrder[]> {
  const { data, error } = await supabase
    .from('marketplace_orders')
    .select('*')
    .eq('buyer_user_id', buyerUserId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as MarketplaceOrder[];
}

export async function fetchOrderItems(orderIds: string[]): Promise<OrderItem[]> {
  if (orderIds.length === 0) return [];
  const { data, error } = await supabase
    .from('marketplace_order_items')
    .select('*')
    .in('order_id', orderIds);
  if (error) throw error;
  return (data ?? []) as OrderItem[];
}

export async function fetchDeliveryZones(supplierId: string): Promise<DeliveryZone[]> {
  const { data, error } = await supabase
    .from('supplier_delivery_zones')
    .select('*')
    .eq('supplier_id', supplierId)
    .eq('is_active', true)
    .order('name');
  if (error) throw error;
  return (data ?? []) as DeliveryZone[];
}

/**
 * Server-computed delivery fee for a zone. Uses the same function the order uses,
 * so the quote the buyer sees is the amount they are charged.
 */
export type MarketplaceRouteQuote = {
  routeQuoteId: string;
  roadDistanceKm: number;
  durationSeconds: number | null;
  expiresAt: string;
};

export async function quoteMarketplaceRoute(params: {
  supplierId: string;
  destinationLat: number;
  destinationLng: number;
}): Promise<MarketplaceRouteQuote> {
  const { data, error } = await supabase.functions.invoke('marketplace-route-quote', {
    body: params,
  });
  if (error) {
    let message = error.message;
    try {
      const response = (error as { context?: Response }).context;
      const payload = response ? await response.clone().json() as { error?: string } : null;
      if (payload?.error) message = payload.error;
    } catch {
      // Keep the SDK error message when no structured function response is available.
    }
    throw new Error(message);
  }
  if (!data?.routeQuoteId || !Number.isFinite(Number(data.roadDistanceKm))) {
    throw new Error(data?.error || 'Could not calculate the road route.');
  }
  return data as MarketplaceRouteQuote;
}

export async function quoteDeliveryFee(
  zoneId: string,
  subtotal: number,
  weightKg: number | null,
  distanceKm: number | null = null
): Promise<number> {
  const { data, error } = await supabase.rpc('resolve_delivery_fee', {
    p_zone_id: zoneId,
    p_subtotal: subtotal,
    p_distance_km: distanceKm,
    p_weight_kg: weightKg,
  });
  if (error) throw error;
  return Number(data ?? 0);
}

export async function fetchOrderPayments(orderIds: string[]): Promise<PaymentRecord[]> {
  if (orderIds.length === 0) return [];
  const { data, error } = await supabase
    .from('marketplace_payments')
    .select('id, order_id, amount, currency, method, provider, provider_ref, status, verified_at, created_at')
    .in('order_id', orderIds)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as PaymentRecord[];
}

export async function fetchSupplierSettlements(supplierId: string): Promise<Settlement[]> {
  const { data, error } = await supabase
    .from('supplier_settlements')
    .select('*')
    .eq('supplier_id', supplierId)
    .order('period_end', { ascending: false });
  if (error) throw error;
  return (data ?? []) as Settlement[];
}

export async function fetchSupplierPayouts(supplierId: string): Promise<PayoutRecord[]> {
  const { data, error } = await supabase
    .from('supplier_payouts')
    .select('*')
    .eq('supplier_id', supplierId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as PayoutRecord[];
}

export async function fetchPayoutAccounts(supplierId: string): Promise<PayoutAccount[]> {
  const { data, error } = await supabase
    .from('supplier_payout_accounts')
    .select('id, supplier_id, method, account_holder_name, bank_name, bank_branch, account_number_masked, account_number_last4, mobile_provider, mobile_number_masked, currency, status, is_default, verified_at, created_at')
    .eq('supplier_id', supplierId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as PayoutAccount[];
}

export async function fetchKycDocuments(supplierId: string): Promise<KycDocument[]> {
  const { data, error } = await supabase
    .from('supplier_kyc_documents')
    .select('*')
    .eq('supplier_id', supplierId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as KycDocument[];
}

export async function fetchInventoryMovements(productIds: string[]): Promise<InventoryMovement[]> {
  if (productIds.length === 0) return [];
  const { data, error } = await supabase
    .from('supplier_inventory_movements')
    .select('id, product_id, movement_type, quantity, quantity_before, quantity_after, reason, created_at')
    .in('product_id', productIds)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  return (data ?? []) as InventoryMovement[];
}

/**
 * Resolve the applicable commission for a supplier: their override if one is set,
 * otherwise the current platform default. Mirrors the order-time logic so the portal
 * can show the rate that will actually be applied.
 */
export function effectiveCommissionPct(
  supplier: Pick<Supplier, 'commission_override_pct'> | null,
  configs: CommissionConfig[]
): number | null {
  if (supplier?.commission_override_pct != null) return Number(supplier.commission_override_pct);
  const now = Date.now();
  const active = configs
    .filter((c) => c.supplier_id === null)
    .filter((c) => new Date(c.effective_from).getTime() <= now)
    .filter((c) => !c.effective_to || new Date(c.effective_to).getTime() > now)
    .sort((a, b) => new Date(b.effective_from).getTime() - new Date(a.effective_from).getTime());
  return active[0] ? Number(active[0].commission_pct) : null;
}

// ---------------------------------------------------------------------------
// Delivery and drivers
// ---------------------------------------------------------------------------

export type DriverVehicleType = 'MOTORBIKE' | 'BICYCLE' | 'PICKUP' | 'VAN' | 'LORRY' | 'OTHER';
export type DriverVerificationStatus =
  | 'PENDING_VERIFICATION'
  | 'VERIFIED'
  | 'REJECTED'
  | 'SUSPENDED'
  | 'EXPIRED';
export type DriverAvailability = 'AVAILABLE' | 'BUSY' | 'OFF_DUTY';
export type DriverOnboardingRoute = 'SELF_REGISTERED' | 'SUPPLIER_INVITED';

export type DeliveryDriver = {
  id: string;
  user_id: string | null;
  full_name: string;
  phone: string;
  email: string | null;
  id_number: string | null;
  licence_number: string | null;
  vehicle_type: DriverVehicleType;
  vehicle_registration: string | null;
  vehicle_capacity_kg: number | null;
  base_town: string | null;
  base_county: string | null;
  onboarding_route: DriverOnboardingRoute;
  verification_status: DriverVerificationStatus;
  verification_notes: string | null;
  verified_at: string | null;
  verification_expires_at: string | null;
  availability: DriverAvailability;
  rating_avg: number | null;
  rating_count: number;
  completed_deliveries: number;
  accepts_location_tracking: boolean;
  tracking_consent_at: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type DriverRelationshipStatus = 'INVITED' | 'ACTIVE' | 'DECLINED' | 'SUSPENDED' | 'ENDED' | 'MARKETPLACE_POOL';

/** A driver as the supplier sees them, from `supplier_drivers()`. */
export type SupplierDriver = {
  driver_id: string;
  relationship_id: string | null;
  full_name: string;
  phone: string;
  email: string | null;
  vehicle_type: DriverVehicleType;
  vehicle_registration: string | null;
  verification_status: DriverVerificationStatus;
  availability: DriverAvailability;
  relationship_status: DriverRelationshipStatus;
  completed_deliveries: number;
  live_assignments: number;
  accepts_location_tracking: boolean;
};

export type AssignmentStatus =
  | 'ASSIGNED'
  | 'ACCEPTED'
  | 'DECLINED'
  | 'IN_TRANSIT'
  | 'ARRIVED'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED';

export type DeliveryAssignment = {
  id: string;
  order_id: string;
  supplier_id: string;
  driver_id: string;
  status: AssignmentStatus;
  journey_stage?: 'OFFERED' | 'TO_SUPPLIER' | 'AT_SUPPLIER' | 'TO_BUYER' | 'AT_BUYER' | 'COMPLETED' | 'FAILED' | 'DECLINED';
  assignment_notes: string | null;
  decline_reason: string | null;
  failure_reason: string | null;
  accepted_at: string | null;
  started_at: string | null;
  arrived_at: string | null;
  completed_at: string | null;
  failed_at: string | null;
  estimated_arrival_at: string | null;
  distance_km: number | null;
  fee_to_driver: number | null;
  created_at: string;
  updated_at: string;
};

export type DeliveryProofType = 'SIGNATURE' | 'PHOTO' | 'OTP' | 'RECIPIENT_NAME' | 'GATE_NOTE';

export type DeliveryProof = {
  id: string;
  assignment_id: string;
  order_id: string;
  driver_id: string;
  proof_type: DeliveryProofType;
  recipient_name: string | null;
  recipient_relationship: string | null;
  recipient_phone: string | null;
  signature_path: string | null;
  photo_path: string | null;
  notes: string | null;
  latitude: number | null;
  longitude: number | null;
  captured_at: string;
};

/** A job in the driver's queue, from `driver_delivery_queue()`. */
export type DriverQueueItem = {
  assignment_id: string;
  order_id: string;
  order_number: string;
  order_status: OrderStatus;
  supplier_id: string;
  supplier_name: string;
  delivery_address: string | null;
  delivery_lat: number | null;
  delivery_lng: number | null;
  delivery_instructions: string | null;
  /** Contacts are independent; supplier phone is never used as a fallback for the buyer. */
  supplier_phone: string | null;
  recipient_phone: string | null;
  total_amount: number;
  currency: string;
  assignment_status: AssignmentStatus;
  estimated_arrival_at: string | null;
  fee_to_driver: number | null;
  has_proof: boolean;
  assigned_at: string;
  vehicle_type?: DriverVehicleType | null;
  outbound_distance_km?: number | null;
  billable_distance_km?: number | null;
  rural_return_km?: number | null;
  base_fee?: number | null;
  distance_fee?: number | null;
  traffic_delay_fee?: number | null;
  waiting_fee?: number | null;
  journey_stage: 'OFFERED' | 'TO_SUPPLIER' | 'AT_SUPPLIER' | 'TO_BUYER' | 'AT_BUYER' | 'COMPLETED' | 'FAILED' | 'DECLINED';
  supplier_address: string | null;
  supplier_lat: number | null;
  supplier_lng: number | null;
  response_expires_at: string | null;
};

export type DeliverySettings = {
  location_retention_days: number;
  proof_retention_days: number;
  require_proof_on_delivery: boolean;
  allow_self_registered_drivers: boolean;
};

export type DriverLocationPoint = {
  id: string;
  assignment_id: string;
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
  speed_kmh: number | null;
  recorded_at: string;
};

export const DRIVER_VEHICLE_TYPES: DriverVehicleType[] = [
  'MOTORBIKE',
  'BICYCLE',
  'PICKUP',
  'VAN',
  'LORRY',
  'OTHER',
];

export const DELIVERY_PROOF_TYPES: DeliveryProofType[] = [
  'RECIPIENT_NAME',
  'SIGNATURE',
  'PHOTO',
  'OTP',
  'GATE_NOTE',
];

/** What a driver may do next, and the action name the server expects. */
export const DRIVER_NEXT_ACTION: Partial<
  Record<AssignmentStatus, { action: 'ACCEPT' | 'START' | 'ARRIVE' | 'PICKUP' | 'COMPLETE'; labelKey: string }>
> = {
  ASSIGNED: { action: 'ACCEPT', labelKey: 'mp.drv.acceptJob' },
  ACCEPTED: { action: 'START', labelKey: 'mp.drv.startTrip' },
  IN_TRANSIT: { action: 'ARRIVE', labelKey: 'mp.drv.markArrived' },
  ARRIVED: { action: 'COMPLETE', labelKey: 'mp.drv.completeJob' },
};

export function driverVerificationTone(status: DriverVerificationStatus): string {
  switch (status) {
    case 'VERIFIED':
      return 'border-leaf-200 bg-leaf-50 text-leaf-700';
    case 'REJECTED':
    case 'SUSPENDED':
      return 'border-danger-500/25 bg-danger-50 text-danger-700';
    case 'PENDING_VERIFICATION':
    case 'EXPIRED':
      return 'border-gold-500/30 bg-gold-50 text-gold-700';
    default:
      return 'border-border bg-muted text-muted-foreground';
  }
}

export function assignmentStatusTone(status: AssignmentStatus): string {
  switch (status) {
    case 'COMPLETED':
      return 'border-leaf-200 bg-leaf-50 text-leaf-700';
    case 'DECLINED':
    case 'FAILED':
    case 'CANCELLED':
      return 'border-danger-500/25 bg-danger-50 text-danger-700';
    case 'ASSIGNED':
      return 'border-gold-500/30 bg-gold-50 text-gold-700';
    default:
      return 'border-brand-200 bg-brand-50 text-brand-700';
  }
}

export function relationshipStatusTone(status: DriverRelationshipStatus): string {
  switch (status) {
    case 'ACTIVE':
      return 'border-leaf-200 bg-leaf-50 text-leaf-700';
    case 'DECLINED':
    case 'ENDED':
      return 'border-danger-500/25 bg-danger-50 text-danger-700';
    case 'INVITED':
      return 'border-gold-500/30 bg-gold-50 text-gold-700';
    default:
      return 'border-border bg-muted text-muted-foreground';
  }
}

export function vehicleLabelKey(vehicle: DriverVehicleType): string {
  return `mp.drv.vehicle.${vehicle}`;
}

/** Signed URL for a private proof-of-delivery attachment. */
export async function deliveryProofUrl(storagePath: string | null): Promise<string | null> {
  if (!storagePath) return null;
  const { data, error } = await supabase.storage
    .from('delivery-proof')
    .createSignedUrl(storagePath, 120);
  if (error) return null;
  return data?.signedUrl ?? null;
}

export async function fetchMyDriverProfile(): Promise<DeliveryDriver | null> {
  const { data, error } = await supabase.from('delivery_drivers').select('*').maybeSingle();
  if (error) throw error;
  return (data as DeliveryDriver) ?? null;
}

/** One buyer's delivery-tracking snapshot for a single order, from `buyer_order_tracking`. */
export type BuyerTracking = {
  order_id: string;
  order_number: string;
  order_status: OrderStatus;
  delivery_address: string | null;
  delivery_lat: number | null;
  delivery_lng: number | null;
  assignment_id: string | null;
  assignment_status: AssignmentStatus | null;
  driver_name: string | null;
  driver_phone: string | null;
  estimated_arrival_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  failed_at: string | null;
  failure_reason: string | null;
  last_lat: number | null;
  last_lng: number | null;
  last_ping_at: string | null;
  last_ping_age_seconds: number | null;
  tracking_active: boolean;
  journey_stage: 'OFFERED' | 'TO_SUPPLIER' | 'AT_SUPPLIER' | 'TO_BUYER' | 'AT_BUYER' | 'COMPLETED' | 'FAILED' | 'DECLINED' | null;
  supplier_name: string | null;
  supplier_address: string | null;
  supplier_lat: number | null;
  supplier_lng: number | null;
};

/** Rows of `buyer_active_deliveries()` — the buyer's orders currently being delivered. */
export type BuyerDeliveryRow = {
  order_id: string;
  order_number: string;
  order_status: OrderStatus;
  supplier_name: string | null;
  total_amount: number | null;
  currency: string;
  delivery_address: string | null;
  delivery_fee: number | null;
  assignment_status: AssignmentStatus | null;
  driver_name: string | null;
  updated_at: string;
  journey_stage: 'OFFERED' | 'TO_SUPPLIER' | 'AT_SUPPLIER' | 'TO_BUYER' | 'AT_BUYER' | 'COMPLETED' | 'FAILED' | 'DECLINED' | null;
};

export async function fetchBuyerActiveDeliveries(): Promise<BuyerDeliveryRow[]> {
  const { data, error } = await supabase.rpc('buyer_active_deliveries');
  if (error) throw error;
  return (data ?? []) as BuyerDeliveryRow[];
}

export async function fetchBuyerOrderTracking(orderId: string): Promise<BuyerTracking | null> {
  const { data, error } = await supabase.rpc('buyer_order_tracking', { p_order_id: orderId });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return (row as BuyerTracking) ?? null;
}

export async function fetchDriverQueue(): Promise<DriverQueueItem[]> {
  const { error: expiryError } = await supabase.rpc('reoffer_expired_marketplace_driver_offers');
  if (expiryError) throw expiryError;
  const { data, error } = await supabase.rpc('driver_delivery_queue_with_contacts');
  if (error) throw error;
  // The contact-aware queue returns independent buyer and supplier numbers.
  return ((data ?? []) as (Omit<DriverQueueItem, 'supplier_phone'> & { supplier_phone?: string | null })[]).map(mapDriverQueueContacts);
}

export async function fetchSupplierDrivers(): Promise<SupplierDriver[]> {
  const { data, error } = await supabase.rpc('supplier_drivers');
  if (error) throw error;
  return (data ?? []) as SupplierDriver[];
}

export async function fetchNearbySupplierDrivers(): Promise<SupplierDriver[]> {
  const { data, error } = await supabase.rpc('supplier_nearby_drivers');
  if (error) throw error;
  return (data ?? []) as SupplierDriver[];
}

/** A driver as the platform review screen sees them, from `marketplace_driver_review_queue()`. */
export type DriverReviewRow = {
  driver_id: string;
  full_name: string;
  phone: string;
  email: string | null;
  id_number: string | null;
  licence_number: string | null;
  vehicle_type: DriverVehicleType;
  vehicle_registration: string | null;
  vehicle_capacity_kg: number | null;
  base_town: string | null;
  base_county: string | null;
  onboarding_route: DriverOnboardingRoute;
  verification_status: DriverVerificationStatus;
  verification_notes: string | null;
  verification_expires_at: string | null;
  verified_at: string | null;
  availability: DriverAvailability;
  is_active: boolean;
  completed_deliveries: number;
  rating_avg: number | null;
  rating_count: number;
  accepts_location_tracking: boolean;
  linked_suppliers: number;
  has_open_assignment: boolean;
  created_at: string;
  updated_at: string;
};

export async function fetchDriverReviewQueue(
  status?: DriverVerificationStatus
): Promise<DriverReviewRow[]> {
  const { data, error } = await supabase.rpc('marketplace_driver_review_queue', {
    p_status: status ?? null,
  });
  if (error) throw error;
  return (data ?? []) as DriverReviewRow[];
}

export async function fetchAssignments(orderIds: string[]): Promise<DeliveryAssignment[]> {
  if (orderIds.length === 0) return [];
  const { data, error } = await supabase
    .from('delivery_assignments')
    .select('*')
    .in('order_id', orderIds)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as DeliveryAssignment[];
}

export async function fetchDeliveryProof(assignmentIds: string[]): Promise<DeliveryProof[]> {
  if (assignmentIds.length === 0) return [];
  const { data, error } = await supabase
    .from('delivery_proof')
    .select('*')
    .in('assignment_id', assignmentIds);
  if (error) throw error;
  return (data ?? []) as DeliveryProof[];
}

export async function fetchDeliveryLocations(
  assignmentId: string,
  limit = 200
): Promise<DriverLocationPoint[]> {
  const { data, error } = await supabase
    .from('delivery_location_updates')
    .select('id, assignment_id, latitude, longitude, accuracy_m, speed_kmh, recorded_at')
    .eq('assignment_id', assignmentId)
    .order('recorded_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as DriverLocationPoint[];
}

export async function fetchDeliverySettings(): Promise<DeliverySettings | null> {
  const { data, error } = await supabase
    .from('marketplace_delivery_settings')
    .select('location_retention_days, proof_retention_days, require_proof_on_delivery, allow_self_registered_drivers')
    .maybeSingle();
  if (error) throw error;
  return (data as DeliverySettings) ?? null;
}

export type DriverRegistrationInput = {
  fullName: string;
  phone: string;
  email?: string | null;
  vehicleType: DriverVehicleType;
  vehicleRegistration?: string | null;
  vehicleCapacityKg?: number | null;
  baseTown?: string | null;
  baseCounty?: string | null;
  idNumber?: string | null;
  licenceNumber?: string | null;
  acceptsTracking: boolean;
};

export async function registerAsDriver(input: DriverRegistrationInput): Promise<DeliveryDriver> {
  const { data, error } = await supabase.rpc('register_as_driver', {
    p_full_name: input.fullName,
    p_phone: input.phone,
    p_email: input.email ?? null,
    p_vehicle_type: input.vehicleType,
    p_vehicle_registration: input.vehicleRegistration ?? null,
    p_vehicle_capacity_kg: input.vehicleCapacityKg ?? null,
    p_base_town: input.baseTown ?? null,
    p_base_county: input.baseCounty ?? null,
    p_id_number: input.idNumber ?? null,
    p_licence_number: input.licenceNumber ?? null,
    p_accepts_tracking: input.acceptsTracking,
  });
  if (error) throw error;
  return data as DeliveryDriver;
}

export async function updateDriverProfile(params: {
  availability?: DriverAvailability;
  acceptsTracking?: boolean;
  vehicleRegistration?: string;
  baseTown?: string;
}): Promise<DeliveryDriver> {
  const { data, error } = await supabase.rpc('update_driver_profile', {
    p_availability: params.availability ?? null,
    p_accepts_tracking: params.acceptsTracking ?? null,
    p_vehicle_registration: params.vehicleRegistration ?? null,
    p_base_town: params.baseTown ?? null,
  });
  if (error) throw error;
  return data as DeliveryDriver;
}

export async function inviteDriver(params: {
  email: string;
  phone?: string;
  fullName?: string;
  notes?: string;
}): Promise<void> {
  const { error } = await supabase.rpc('invite_driver', {
    p_email: params.email,
    p_phone: params.phone ?? null,
    p_full_name: params.fullName ?? null,
    p_notes: params.notes ?? null,
  });
  if (error) throw error;

  // Send the invitation email via edge function (best-effort, does not block the RPC)
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) return;

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
    if (!supabaseUrl || !supabaseAnonKey) return;

    // Fetch supplier name for the email body
    const { data: supplier } = await supabase
      .from('suppliers')
      .select('trading_name, legal_name')
      .maybeSingle();
    const supplierName = supplier?.trading_name || supplier?.legal_name || 'a supplier';

    await fetch(`${supabaseUrl}/functions/v1/send-driver-invite`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
        apikey: supabaseAnonKey,
      },
      body: JSON.stringify({
        email: params.email,
        supplierName,
        driverName: params.fullName ?? params.email,
      }),
    });
  } catch {
    // Email failure is not fatal — the relationship was already created
  }
}

export async function respondToDriverInvite(
  relationshipId: string,
  accept: boolean,
  reason?: string
): Promise<void> {
  const { error } = await supabase.rpc('respond_to_driver_invite', {
    p_relationship_id: relationshipId,
    p_accept: accept,
    p_reason: reason ?? null,
  });
  if (error) throw error;
}

export async function setDriverRelationshipStatus(
  relationshipId: string,
  status: 'ACTIVE' | 'SUSPENDED' | 'ENDED',
  reason?: string
): Promise<void> {
  const { error } = await supabase.rpc('set_driver_relationship_status', {
    p_relationship_id: relationshipId,
    p_status: status,
    p_reason: reason ?? null,
  });
  if (error) throw error;
}

export async function reviewDriverVerification(params: {
  driverId: string;
  status: DriverVerificationStatus;
  notes?: string;
  expiresAt?: string | null;
}): Promise<void> {
  const { error } = await supabase.rpc('review_driver_verification', {
    p_driver_id: params.driverId,
    p_status: params.status,
    p_notes: params.notes ?? null,
    p_expires_at: params.expiresAt ?? null,
  });
  if (error) throw error;
}

export async function assignOrderToDriver(params: {
  orderId: string;
  driverId: string;
  notes?: string;
  estimatedArrivalAt?: string | null;
  feeToDriver?: number | null;
  distanceKm?: number | null;
}): Promise<DeliveryAssignment> {
  const { data, error } = await supabase.rpc('assign_order_to_driver', {
    p_order_id: params.orderId,
    p_driver_id: params.driverId,
    p_notes: params.notes ?? null,
    p_estimated_arrival_at: params.estimatedArrivalAt ?? null,
    p_fee_to_driver: params.feeToDriver ?? null,
    p_distance_km: params.distanceKm ?? null,
  });
  if (error) throw error;
  return data as DeliveryAssignment;
}

export async function driverRespondToAssignment(
  assignmentId: string,
  action: 'ACCEPT' | 'DECLINE' | 'START' | 'ARRIVE' | 'PICKUP' | 'COMPLETE' | 'FAIL',
  reason?: string
): Promise<DeliveryAssignment> {
  const { data, error } = await supabase.rpc('driver_respond_to_assignment', {
    p_assignment_id: assignmentId,
    p_action: action,
    p_reason: reason ?? null,
  });
  if (error) throw error;
  return data as DeliveryAssignment;
}

export async function recordDeliveryLocation(params: {
  assignmentId: string;
  latitude: number;
  longitude: number;
  accuracyM?: number | null;
  speedKmh?: number | null;
  headingDeg?: number | null;
}): Promise<void> {
  const { error } = await supabase.rpc('record_delivery_location', {
    p_assignment_id: params.assignmentId,
    p_latitude: params.latitude,
    p_longitude: params.longitude,
    p_accuracy_m: params.accuracyM ?? null,
    p_speed_kmh: params.speedKmh ?? null,
    p_heading_deg: params.headingDeg ?? null,
  });
  if (error) throw error;
}

export async function submitDeliveryProof(params: {
  assignmentId: string;
  proofType: DeliveryProofType;
  recipientName?: string;
  recipientRelationship?: string;
  recipientPhone?: string;
  signaturePath?: string;
  photoPath?: string;
  notes?: string;
  latitude?: number | null;
  longitude?: number | null;
}): Promise<DeliveryProof> {
  const { data, error } = await supabase.rpc('submit_delivery_proof', {
    p_assignment_id: params.assignmentId,
    p_proof_type: params.proofType,
    p_recipient_name: params.recipientName ?? null,
    p_recipient_relationship: params.recipientRelationship ?? null,
    p_recipient_phone: params.recipientPhone ?? null,
    p_signature_path: params.signaturePath ?? null,
    p_photo_path: params.photoPath ?? null,
    p_notes: params.notes ?? null,
    p_latitude: params.latitude ?? null,
    p_longitude: params.longitude ?? null,
  });
  if (error) throw error;
  return data as DeliveryProof;
}

// ---------------------------------------------------------------------------
// Driver earnings and delivery history
// ---------------------------------------------------------------------------

export type DriverEarningsSummary = {
  gross_earnings: number;
  commission_total: number;
  total_earnings: number;
  completed_count: number;
  avg_rating: number | null;
  rating_count: number;
  currency: string;
};

export type DeliveryHistoryItem = {
  assignment_id: string;
  order_id: string;
  order_number: string;
  supplier_name: string | null;
  assignment_status: AssignmentStatus;
  fee_to_driver: number | null;
  driver_commission_pct: number;
  driver_commission_amount: number;
  net_earnings: number;
  currency: string;
  delivery_address: string | null;
  has_proof: boolean;
  completed_at: string | null;
  created_at: string;
};

export async function fetchDriverEarningsSummary(): Promise<DriverEarningsSummary | null> {
  const { data, error } = await supabase.rpc('driver_earnings_summary');
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return (row as DriverEarningsSummary | null) ?? null;
}

export async function fetchDriverDeliveryHistory(limit = 50): Promise<DeliveryHistoryItem[]> {
  const { data, error } = await supabase.rpc('driver_delivery_history', { p_limit: limit });
  if (error) throw error;
  return (data ?? []) as DeliveryHistoryItem[];
}

// ---------------------------------------------------------------------------
// Push notification subscriptions
// ---------------------------------------------------------------------------

export type PushSubscriptionRecord = {
  id: string;
  endpoint: string;
  created_at: string;
};

export async function fetchPushSubscriptions(): Promise<PushSubscriptionRecord[]> {
  const { data, error } = await supabase
    .from('push_subscriptions')
    .select('id, endpoint, created_at')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as PushSubscriptionRecord[];
}

export async function savePushSubscription(sub: {
  endpoint: string;
  p256dhKey: string;
  authSecret: string;
}): Promise<void> {
  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      endpoint: sub.endpoint,
      p256dh_key: sub.p256dhKey,
      auth_secret: sub.authSecret,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,endpoint' }
  );
  if (error) throw error;
}

export async function removePushSubscription(endpoint: string): Promise<void> {
  const { error } = await supabase
    .from('push_subscriptions')
    .delete()
    .eq('endpoint', endpoint);
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Supplier dashboard stats
// ---------------------------------------------------------------------------

export type SupplierDashboardStats = {
  gross_sales: number;
  commission_paid: number;
  net_payable: number;
  total_orders: number;
  pending_orders: number;
  completed_orders: number;
  currency: string;
};

export async function fetchSupplierDashboardStats(): Promise<SupplierDashboardStats | null> {
  const { data, error } = await supabase.rpc('supplier_dashboard_stats');
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return (row as SupplierDashboardStats | null) ?? null;
}

// ---------------------------------------------------------------------------
// Supplier payout requests
// ---------------------------------------------------------------------------

export type SupplierAvailableBalance = {
  /** Settled money the supplier can still withdraw, after in-flight requests. */
  available: number;
  /** Payout requests already submitted and awaiting review. */
  pending: number;
  /** Value of this supplier's orders currently under dispute. */
  disputed: number;
  /** Everything settled to date, whether withdrawn or not. */
  settled_total: number;
  /** Already paid out to the supplier. */
  paid_total: number;
  currency: string;
};

export async function fetchSupplierAvailableBalance(): Promise<SupplierAvailableBalance | null> {
  const { data, error } = await supabase.rpc('supplier_available_balance');
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return (row as SupplierAvailableBalance | null) ?? null;
}

export async function requestSupplierPayout(amount: number, payoutAccountId?: string | null): Promise<void> {
  const { error } = await supabase.rpc('request_supplier_payout', {
    p_amount: amount,
    p_payout_account_id: payoutAccountId ?? null,
  });
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Approved drivers in a supplier's town
// ---------------------------------------------------------------------------

export type ApprovedDriverInTown = {
  driver_id: string;
  full_name: string;
  phone: string;
  email: string | null;
  vehicle_type: DriverVehicleType;
  vehicle_registration: string | null;
  verification_status: DriverVerificationStatus;
  availability: DriverAvailability;
  completed_deliveries: number;
  rating_avg: number | null;
  rating_count: number;
  base_town: string | null;
  base_county: string | null;
  relationship_status: DriverRelationshipStatus | null;
};

export async function fetchApprovedDriversInTown(county: string, town?: string | null): Promise<ApprovedDriverInTown[]> {
  let query = supabase
    .from('delivery_drivers')
    .select(`
      id, full_name, phone, email, vehicle_type, vehicle_registration,
      verification_status, availability, completed_deliveries,
      rating_avg, rating_count, base_town, base_county
    `)
    .eq('verification_status', 'VERIFIED')
    .eq('is_active', true)
    .eq('base_county', county)
    .order('completed_deliveries', { ascending: false });

  if (town) {
    query = query.eq('base_town', town);
  }

  const { data, error } = await query.limit(20);
  if (error) throw error;
  return (data ?? []) as unknown as ApprovedDriverInTown[];
}

// ---------------------------------------------------------------------------
// Driver payout requests
// ---------------------------------------------------------------------------

export type DriverPayoutMethod = 'MOBILE_MONEY' | 'BANK';

export type DriverAvailableBalance = {
  total_earnings: number;
  pending_requests: number;
  available_balance: number;
  currency: string;
};

export type DriverPayoutRequest = {
  request_id: string;
  amount: number;
  currency: string;
  method: DriverPayoutMethod;
  status: 'PENDING' | 'APPROVED' | 'PAID' | 'FAILED' | 'REJECTED';
  requested_at: string;
  processed_at: string | null;
  admin_notes: string | null;
};

export async function fetchDriverAvailableBalance(): Promise<DriverAvailableBalance | null> {
  const { data, error } = await supabase.rpc('driver_available_balance');
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return (row as DriverAvailableBalance | null) ?? null;
}

export async function requestDriverPayout(params: {
  amount: number;
  method: DriverPayoutMethod;
  mobileProvider?: string | null;
  mobileNumber?: string | null;
  bankName?: string | null;
  bankBranch?: string | null;
  accountNumber?: string | null;
  accountHolderName: string;
}): Promise<string> {
  const { data, error } = await supabase.rpc('request_driver_payout', {
    p_amount: params.amount,
    p_method: params.method,
    p_mobile_provider: params.mobileProvider ?? null,
    p_mobile_number: params.mobileNumber ?? null,
    p_bank_name: params.bankName ?? null,
    p_bank_branch: params.bankBranch ?? null,
    p_account_number: params.accountNumber ?? null,
    p_account_holder_name: params.accountHolderName,
  });
  if (error) throw error;
  return data as string;
}

export async function fetchDriverPayoutHistory(limit = 20): Promise<DriverPayoutRequest[]> {
  const { data, error } = await supabase.rpc('driver_payout_history', { p_limit: limit });
  if (error) throw error;
  return (data ?? []) as DriverPayoutRequest[];
}

// ---------------------------------------------------------------------------
// Admin payout review
// ---------------------------------------------------------------------------

export type AdminPayoutQueueRow = {
  request_id: string;
  driver_id: string;
  driver_name: string;
  driver_phone: string;
  amount: number;
  currency: string;
  method: DriverPayoutMethod;
  status: 'PENDING' | 'APPROVED' | 'PAID' | 'FAILED' | 'REJECTED';
  account_holder_name: string;
  mobile_provider: string | null;
  mobile_number: string | null;
  bank_name: string | null;
  bank_branch: string | null;
  account_number: string | null;
  requested_at: string;
  processed_at: string | null;
  admin_notes: string | null;
};

export async function fetchAdminPayoutQueue(): Promise<AdminPayoutQueueRow[]> {
  const { data, error } = await supabase.rpc('admin_driver_payout_queue');
  if (error) throw error;
  return (data ?? []) as AdminPayoutQueueRow[];
}

export async function processDriverPayout(params: {
  requestId: string;
  status: 'APPROVED' | 'PAID' | 'FAILED' | 'REJECTED';
  adminNotes?: string | null;
}): Promise<string> {
  const { data, error } = await supabase.rpc('process_driver_payout', {
    p_request_id: params.requestId,
    p_status: params.status,
    p_admin_notes: params.adminNotes ?? null,
  });
  if (error) throw error;
  return data as string;
}

// ---------------------------------------------------------------------------
// Admin supplier payout review
// ---------------------------------------------------------------------------

export type AdminSupplierPayoutStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'APPROVED'
  | 'PAID'
  | 'FAILED'
  | 'REJECTED'
  | 'REVERSED';

export type AdminSupplierPayoutQueueRow = {
  payout_id: string;
  supplier_id: string;
  supplier_name: string;
  supplier_town: string | null;
  supplier_county: string | null;
  supplier_phone: string | null;
  supplier_email: string | null;
  amount: number;
  currency: string;
  method: PayoutMethod | null;
  status: AdminSupplierPayoutStatus;
  account_holder_name: string | null;
  account_status: PayoutAccountStatus | null;
  bank_name: string | null;
  bank_branch: string | null;
  account_number_masked: string | null;
  mobile_provider: string | null;
  mobile_number_masked: string | null;
  requested_at: string;
  approved_at: string | null;
  paid_at: string | null;
  failure_reason: string | null;
};

export async function fetchAdminSupplierPayoutQueue(): Promise<AdminSupplierPayoutQueueRow[]> {
  const { data, error } = await supabase.rpc('admin_supplier_payout_queue');
  if (error) throw error;
  return (data ?? []) as AdminSupplierPayoutQueueRow[];
}

export async function processSupplierPayout(params: {
  payoutId: string;
  status: 'APPROVED' | 'PAID' | 'FAILED' | 'REJECTED';
  adminNotes?: string | null;
}): Promise<string> {
  const { data, error } = await supabase.rpc('process_supplier_payout', {
    p_payout_id: params.payoutId,
    p_status: params.status,
    p_admin_notes: params.adminNotes ?? null,
  });
  if (error) throw error;
  return data as string;
}

// ---------------------------------------------------------------------------
// Delivery route map
// ---------------------------------------------------------------------------

export type RoutePoint = {
  latitude: number;
  longitude: number;
  recorded_at: string;
  accuracy_m: number | null;
  speed_kmh: number | null;
};

export async function fetchDeliveryRoutePoints(assignmentId: string): Promise<RoutePoint[]> {
  const { data, error } = await supabase.rpc('delivery_route_points', {
    p_assignment_id: assignmentId,
  });
  if (error) throw error;
  return (data ?? []) as RoutePoint[];
}

// ---------------------------------------------------------------------------
// Order chat
// ---------------------------------------------------------------------------

export type ChatMessage = {
  message_id: string;
  sender_user_id: string;
  sender_role: 'BUYER' | 'SUPPLIER' | 'DRIVER' | 'ADMIN';
  sender_name: string;
  body: string;
  created_at: string;
};

export async function fetchOrderChat(orderId: string, limit = 50): Promise<ChatMessage[]> {
  const { data, error } = await supabase.rpc('order_chat', {
    p_order_id: orderId,
    p_limit: limit,
  });
  if (error) throw error;
  return (data ?? []) as ChatMessage[];
}

export async function sendOrderChatMessage(orderId: string, body: string): Promise<string> {
  const { data, error } = await supabase.rpc('send_order_chat_message', {
    p_order_id: orderId,
    p_body: body,
  });
  if (error) throw error;
  return data as string;
}

// ---------------------------------------------------------------------------
// Promotions and volume pricing
// ---------------------------------------------------------------------------

export type PromotionType = 'PERCENT_OFF' | 'AMOUNT_OFF' | 'VOLUME_TIER';

/** One rung of a VOLUME_TIER promotion. Stored as JSON on the promotion row. */
export type VolumeTier = {
  min_qty: number;
  discount_pct: number;
};

export type Promotion = {
  id: string;
  supplier_id: string;
  product_id: string | null;
  name: string;
  promotion_type: PromotionType;
  discount_pct: number | null;
  discount_amount: number | null;
  min_quantity: number;
  tier_thresholds: VolumeTier[] | null;
  starts_at: string;
  ends_at: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export const PROMOTION_TYPES: PromotionType[] = ['PERCENT_OFF', 'AMOUNT_OFF', 'VOLUME_TIER'];

/**
 * Whether a promotion is running right now. A promotion that is switched on but
 * outside its window is not live, and the catalogue will not apply it.
 */
export function promotionIsLive(promotion: Promotion): boolean {
  if (!promotion.is_active) return false;
  const now = Date.now();
  if (new Date(promotion.starts_at).getTime() > now) return false;
  if (promotion.ends_at && new Date(promotion.ends_at).getTime() <= now) return false;
  return true;
}

export function promotionTone(promotion: Promotion): string {
  if (!promotion.is_active) return 'border-border bg-muted text-muted-foreground';
  if (new Date(promotion.starts_at).getTime() > Date.now()) {
    return 'border-gold-500/30 bg-gold-50 text-gold-700';
  }
  if (promotion.ends_at && new Date(promotion.ends_at).getTime() <= Date.now()) {
    return 'border-border bg-muted text-muted-foreground';
  }
  return 'border-leaf-200 bg-leaf-50 text-leaf-700';
}

/** A short human summary of what the promotion does, for a table cell. */
export function promotionSummary(promotion: Promotion): string {
  if (promotion.promotion_type === 'PERCENT_OFF') return `${promotion.discount_pct ?? 0}%`;
  if (promotion.promotion_type === 'AMOUNT_OFF') return formatMoney(promotion.discount_amount ?? 0);
  const tiers = promotion.tier_thresholds ?? [];
  if (tiers.length === 0) return '—';
  return tiers
    .map((tier) => `${formatQuantity(tier.min_qty)}+ → ${tier.discount_pct}%`)
    .join(', ');
}

export async function fetchSupplierPromotions(supplierId: string): Promise<Promotion[]> {
  const { data, error } = await supabase
    .from('supplier_promotions')
    .select('*')
    .eq('supplier_id', supplierId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as Promotion[];
}

export type PromotionInput = {
  name: string;
  promotionType: PromotionType;
  productId: string | null;
  discountPct: number | null;
  discountAmount: number | null;
  minQuantity: number;
  tiers: VolumeTier[];
  startsAt: string;
  endsAt: string | null;
  isActive: boolean;
};

/**
 * The database enforces that each promotion type carries the value it needs and that
 * the window is ordered, so these mirror those constraints and give the supplier a
 * readable message instead of a constraint violation.
 */
export function validatePromotion(input: PromotionInput): string | null {
  if (!input.name.trim()) return 'name';
  if (input.promotionType === 'PERCENT_OFF') {
    if (input.discountPct === null || input.discountPct <= 0 || input.discountPct > 100) {
      return 'percent';
    }
  }
  if (input.promotionType === 'AMOUNT_OFF') {
    if (input.discountAmount === null || input.discountAmount <= 0) return 'amount';
  }
  if (input.promotionType === 'VOLUME_TIER') {
    if (input.tiers.length === 0) return 'tiers';
    if (input.tiers.some((t) => t.min_qty <= 0)) return 'tiers';
    if (input.tiers.some((t) => t.discount_pct <= 0 || t.discount_pct > 100)) return 'tiers';
  }
  if (input.minQuantity <= 0) return 'minQuantity';
  if (input.endsAt && new Date(input.endsAt).getTime() <= new Date(input.startsAt).getTime()) {
    return 'window';
  }
  return null;
}

function promotionRow(supplierId: string, input: PromotionInput) {
  return {
    supplier_id: supplierId,
    product_id: input.productId,
    name: input.name.trim(),
    promotion_type: input.promotionType,
    discount_pct: input.promotionType === 'PERCENT_OFF' ? input.discountPct : null,
    discount_amount: input.promotionType === 'AMOUNT_OFF' ? input.discountAmount : null,
    min_quantity: input.minQuantity,
    tier_thresholds: input.promotionType === 'VOLUME_TIER' ? input.tiers : null,
    starts_at: input.startsAt,
    ends_at: input.endsAt,
    is_active: input.isActive,
    updated_at: new Date().toISOString(),
  };
}

export async function createPromotion(supplierId: string, input: PromotionInput): Promise<void> {
  const { error } = await supabase.from('supplier_promotions').insert(promotionRow(supplierId, input));
  if (error) throw error;
}

export async function updatePromotion(
  promotionId: string,
  supplierId: string,
  input: PromotionInput
): Promise<void> {
  const { error } = await supabase
    .from('supplier_promotions')
    .update(promotionRow(supplierId, input))
    .eq('id', promotionId);
  if (error) throw error;
}

export async function setPromotionActive(promotionId: string, isActive: boolean): Promise<void> {
  const { error } = await supabase
    .from('supplier_promotions')
    .update({ is_active: isActive, updated_at: new Date().toISOString() })
    .eq('id', promotionId);
  if (error) throw error;
}

export async function deletePromotion(promotionId: string): Promise<void> {
  const { error } = await supabase.from('supplier_promotions').delete().eq('id', promotionId);
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Ratings and reviews
// ---------------------------------------------------------------------------

export type OrderRating = {
  id: string;
  order_id: string;
  supplier_id: string;
  product_id: string | null;
  buyer_user_id: string;
  rating: number;
  title: string | null;
  comment: string | null;
  delivery_rating: number | null;
  is_hidden: boolean;
  hidden_reason: string | null;
  supplier_reply: string | null;
  replied_at: string | null;
  created_at: string;
};

export type SupplierRating = {
  id: string;
  order_id: string;
  order_number: string;
  product_id: string | null;
  product_name: string | null;
  rating: number;
  title: string | null;
  comment: string | null;
  delivery_rating: number | null;
  is_hidden: boolean;
  hidden_reason: string | null;
  supplier_reply: string | null;
  replied_at: string | null;
  created_at: string;
};

export type PublicRating = {
  id: string;
  rating: number;
  title: string | null;
  comment: string | null;
  delivery_rating: number | null;
  supplier_reply: string | null;
  replied_at: string | null;
  created_at: string;
  reviewer_label: string;
};

/** Renders 1 to 5 as filled and empty stars. */
export function starStates(rating: number): ('full' | 'empty')[] {
  const rounded = Math.round(Number(rating) || 0);
  return [1, 2, 3, 4, 5].map((n) => (n <= rounded ? 'full' : 'empty'));
}

/** One decimal place, or a dash when nothing has been rated yet. */
export function formatRating(average: number | null | undefined, count: number): string {
  if (!count || average == null) return '—';
  return Number(average).toFixed(1);
}

/** The rating the signed-in buyer already left for this order, if any. */
export async function fetchOrderRating(orderId: string): Promise<OrderRating | null> {
  const { data, error } = await supabase
    .from('order_ratings')
    .select('*')
    .eq('order_id', orderId)
    .maybeSingle();
  if (error) throw error;
  return (data as OrderRating | null) ?? null;
}

export async function submitOrderRating(params: {
  orderId: string;
  rating: number;
  title?: string;
  comment?: string;
  deliveryRating?: number | null;
}): Promise<string> {
  const { data, error } = await supabase.rpc('submit_order_rating', {
    p_order_id: params.orderId,
    p_rating: params.rating,
    p_title: params.title?.trim() || null,
    p_comment: params.comment?.trim() || null,
    p_delivery_rating: params.deliveryRating ?? null,
  });
  if (error) throw error;
  return data as string;
}

export async function fetchSupplierRatings(): Promise<SupplierRating[]> {
  const { data, error } = await supabase.rpc('supplier_ratings');
  if (error) throw error;
  return (data ?? []) as SupplierRating[];
}

export async function fetchPublicRatings(supplierId: string, limit = 20): Promise<PublicRating[]> {
  const { data, error } = await supabase.rpc('supplier_public_ratings', {
    p_supplier_id: supplierId,
    p_limit: limit,
  });
  if (error) throw error;
  return (data ?? []) as PublicRating[];
}

export async function replyToRating(ratingId: string, reply: string): Promise<void> {
  const { error } = await supabase.rpc('reply_to_rating', {
    p_rating_id: ratingId,
    p_reply: reply,
  });
  if (error) throw error;
}

export async function moderateRating(
  ratingId: string,
  hide: boolean,
  reason?: string
): Promise<void> {
  const { error } = await supabase.rpc('moderate_rating', {
    p_rating_id: ratingId,
    p_hide: hide,
    p_reason: reason ?? null,
  });
  if (error) throw error;
}

// ---------------------------------------------------------------- reporting

export type MarketplaceReport = {
  period: { from: string; to: string };
  funnel: {
    placed: number; paid: number; accepted: number; dispatched: number;
    delivered: number; cancelled: number; refunded: number; disputed: number;
  };
  money: {
    gmv: number; product_revenue: number; discounts_given: number;
    delivery_fees: number; commission: number; supplier_payable: number;
    refunded: number; average_order_value: number; currency: string;
  };
  delivery: {
    delivered_count: number; average_hours_to_deliver: number;
    average_hours_supplier_accept: number; on_time_hint: number;
  };
  suppliers: {
    total: number; approved: number; pending_verification: number;
    suspended: number; expired: number; awaiting_payout_account: number;
  };
  catalogue: { published: number; out_of_stock: number; low_stock: number };
  health: {
    notification_backlog: number; notification_failed: number;
    notification_oldest_pending: string | null;
    orders_stuck_paid: number; orders_stuck_dispatched: number;
    refunds_awaiting_decision: number; payout_accounts_pending: number;
    unanswered_low_ratings: number;
  };
  top_suppliers: {
    supplier_id: string; supplier_name: string;
    orders: number; gmv: number; commission: number;
  }[];
};

export async function fetchMarketplaceReport(
  from?: string,
  to?: string
): Promise<MarketplaceReport> {
  const { data, error } = await supabase.rpc('marketplace_report', {
    p_from: from ?? null,
    p_to: to ?? null,
  });
  if (error) throw error;
  return data as MarketplaceReport;
}

/** The kinds of trouble the "Needs attention" panel counts. */
export type AttentionKind =
  | 'orders_stuck_paid'
  | 'orders_stuck_dispatched'
  | 'refunds_awaiting_decision'
  | 'payouts_pending'
  | 'low_ratings'
  | 'notif_backlog'
  | 'notif_failed';

/** Where an attention item is dealt with, so the panel can offer the right action. */
export type AttentionLinkHint =
  | 'disputes' | 'finance' | 'supplier-payouts' | 'suppliers' | 'reports';

/**
 * One flagged record behind an attention count. Every kind returns the same shape so
 * the admin panel can render any of them the same way.
 */
export type MarketplaceAttentionItem = {
  id: string;
  title: string;
  subtitle: string;
  detail: string;
  created_at: string;
  link_type: 'order' | 'supplier_payout' | 'review' | 'notification';
  link_id: string;
  link_hint: AttentionLinkHint;
  severity: 'WARNING' | 'CRITICAL';
};

/**
 * The actual records behind one "Needs attention" count. Platform administrators only.
 */
export async function fetchMarketplaceAttentionItems(
  kind: AttentionKind,
  limit = 50
): Promise<MarketplaceAttentionItem[]> {
  const { data, error } = await supabase.rpc('marketplace_attention_items', {
    p_kind: kind,
    p_limit: limit,
  });
  if (error) throw error;
  return (data ?? []) as MarketplaceAttentionItem[];
}

/** Puts a failed or skipped notification back on the queue. */
export async function retryMarketplaceNotification(id: string): Promise<void> {
  const { error } = await supabase.rpc('retry_marketplace_notification', { p_id: id });
  if (error) throw error;
}

/** Takes a hopeless notification out of the queue. The row is kept as SKIPPED. */
export async function discardMarketplaceNotification(id: string): Promise<void> {
  const { error } = await supabase.rpc('discard_marketplace_notification', { p_id: id });
  if (error) throw error;
}

/** Requeues every failed notification. Returns how many were put back. */
export async function retryAllFailedNotifications(): Promise<number> {
  const { data, error } = await supabase.rpc('retry_all_failed_notifications');
  if (error) throw error;
  return Number(data ?? 0);
}

// ---------------------------------------------------------------- refunds and reconciliation

export type ReconciliationRow = {
  supplier_id: string;
  supplier_name: string;
  orders_count: number;
  collected: number;
  commission_earned: number;
  refunded: number;
  commission_reversed: number;
  net_payable: number;
  settled: number;
  paid_out: number;
  outstanding: number;
  currency: string;
};

/** Orders sitting in REFUND_PENDING, waiting on a platform decision. */
export async function fetchOrdersAwaitingRefund(): Promise<MarketplaceOrder[]> {
  const { data, error } = await supabase
    .from('marketplace_orders')
    .select('*')
    .eq('status', 'REFUND_PENDING')
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as MarketplaceOrder[];
}

// ---------------------------------------------------------------------------
// Buyer disputes
// ---------------------------------------------------------------------------

export type DisputeOutcome = 'REFUND' | 'UPHOLD' | 'CANCEL';

/** A disputed order as the review queue returns it, with names resolved. */
export type DisputedOrder = MarketplaceOrder & {
  buyer_name: string | null;
  supplier_name: string | null;
  order_age_hours: number;
};

/** Orders a buyer has flagged, oldest first, for the platform review queue. */
export async function fetchDisputedOrders(): Promise<DisputedOrder[]> {
  const { data, error } = await supabase.rpc('disputed_orders_queue');
  if (error) throw error;
  return (data ?? []) as DisputedOrder[];
}

/**
 * Resolves a dispute. REFUND hands the order to the refund queue, UPHOLD returns
 * it to delivered so it settles again, CANCEL voids it. Platform administrators only.
 */
export async function resolveOrderDispute(
  orderId: string,
  outcome: DisputeOutcome,
  resolution?: string
): Promise<void> {
  const { error } = await supabase.rpc('resolve_order_dispute', {
    p_order_id: orderId,
    p_outcome: outcome,
    p_resolution: resolution?.trim() || null,
  });
  if (error) throw error;
}

/**
 * Issues a refund. Passing no amount refunds the order in full. The server decides the
 * commission reversal from the policy in force when the order was placed.
 */
export async function issueRefund(
  orderId: string,
  amount: number | null,
  reason?: string
): Promise<void> {
  const { error } = await supabase.rpc('issue_marketplace_refund', {
    p_order_id: orderId,
    p_amount: amount,
    p_reason: reason?.trim() || null,
  });
  if (error) throw error;
}

export async function fetchReconciliation(
  from?: string,
  to?: string
): Promise<ReconciliationRow[]> {
  const { data, error } = await supabase.rpc('marketplace_reconciliation', {
    p_from: from ?? null,
    p_to: to ?? null,
  });
  if (error) throw error;
  return (data ?? []) as ReconciliationRow[];
}

/** Upload a proof attachment into the driver's own folder in the private bucket. */
export async function uploadDeliveryProofFile(
  driverId: string,
  assignmentId: string,
  file: File,
  kind: 'signature' | 'photo'
): Promise<string> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80);
  const path = `${driverId}/${assignmentId}/${kind}-${Date.now()}-${safeName}`;
  const { error } = await supabase.storage.from('delivery-proof').upload(path, file, {
    cacheControl: '3600',
    upsert: false,
    contentType: file.type || undefined,
  });
  if (error) throw error;
  return path;
}
