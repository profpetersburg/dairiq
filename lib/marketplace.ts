import { supabase } from '@/lib/supabase';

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
  DISPATCHED: 'OUT_FOR_DELIVERY',
  OUT_FOR_DELIVERY: 'DELIVERED',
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
      return 'border-success/20 bg-success/10 text-success';
    case 'CANCELLED':
    case 'REFUNDED':
      return 'border-border bg-muted text-muted-foreground';
    case 'DISPUTED':
      return 'border-destructive/20 bg-destructive/10 text-destructive';
    case 'REFUND_PENDING':
    case 'PENDING_PAYMENT':
      return 'border-warning/20 bg-warning/10 text-warning';
    default:
      return 'border-primary/20 bg-primary/10 text-primary';
  }
}

export function supplierStatusTone(status: SupplierStatus): string {
  switch (status) {
    case 'APPROVED':
      return 'border-success/20 bg-success/10 text-success';
    case 'REJECTED':
    case 'SUSPENDED':
      return 'border-destructive/20 bg-destructive/10 text-destructive';
    case 'PENDING_VERIFICATION':
      return 'border-warning/20 bg-warning/10 text-warning';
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

/** Public URL for a product image, or null when the product has no image. */
export function productImageUrl(imagePath: string | null): string | null {
  if (!imagePath) return null;
  return supabase.storage.from('marketplace-products').getPublicUrl(imagePath).data.publicUrl;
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
  const { data, error } = await supabase.rpc('supplier_catalogue');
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

export async function fetchMyOrders(): Promise<MarketplaceOrder[]> {
  const { data, error } = await supabase
    .from('marketplace_orders')
    .select('*')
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
    .select('id, supplier_id, name, pricing_mode, flat_fee, free_delivery_threshold, min_order_value, estimated_days_min, estimated_days_max, is_active')
    .eq('supplier_id', supplierId)
    .eq('is_active', true)
    .order('name');
  if (error) throw error;
  return (data ?? []) as DeliveryZone[];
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
