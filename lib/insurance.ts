import { supabase } from './supabase';

const PROXY_URL = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/modela-proxy`;

async function callProxy(action: string, body: Record<string, unknown> = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const response = await fetch(`${PROXY_URL}/${action}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
      apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    },
    body: JSON.stringify(body),
  });

  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new Error(data?.error || `Request failed (${response.status})`);
  }
  return data;
}

export type InsuranceProduct = {
  id: string;
  modela_product_id: string;
  name: string;
  description: string;
  cover_options: Array<{ id: string; name: string; required: boolean }>;
  required_fields: Array<{ name: string; label: string; required: boolean; type: string }>;
  required_documents: Array<{ type: string; label: string; required: boolean }>;
  is_active: boolean;
};

export type InsuranceApplication = {
  id: string;
  farm_id: string;
  product_id: string | null;
  modela_product_id: string | null;
  application_reference: string;
  modela_order_id: string | null;
  status: string;
  modela_status: string | null;
  proposer: Record<string, unknown>;
  farm_details: Record<string, unknown>;
  veterinary: Record<string, unknown>;
  risk_history: Record<string, unknown>;
  cover: Record<string, unknown>;
  declarations: Record<string, unknown>;
  additional_info_requested: Record<string, unknown> | null;
  submitted_at: string | null;
  quote_requested_at: string | null;
  quote_accepted_at: string | null;
  payment_initiated_at: string | null;
  payment_confirmed_at: string | null;
  policy_issued_at: string | null;
  policy_number: string | null;
  policy_start_date: string | null;
  policy_end_date: string | null;
  policy_document_url: string | null;
  created_at: string;
  updated_at: string;
};

export type InsuranceAnimal = {
  id: string;
  application_id: string;
  animal_id: string | null;
  tag: string;
  name: string;
  breed: string;
  sex: string;
  birth_date: string | null;
  weight: number | null;
  declared_value: number | null;
  health_status: string;
  sequence: number;
};

export type InsuranceQuote = {
  id: string;
  application_id: string;
  quote_reference: string | null;
  status: string;
  insurer_name: string | null;
  premium: number | null;
  modela_fee: number | null;
  fee_tax: number | null;
  total_payable: number | null;
  accepted_total: number | null;
  accepted_quote_ref: string | null;
  exclusions: unknown[];
  quote_expiry: string | null;
  requested_at: string;
  responded_at: string | null;
  accepted_at: string | null;
};

export type InsuranceEvent = {
  id: string;
  application_id: string;
  modela_event_id: string | null;
  event_type: string;
  event_description: string;
  modela_status: string | null;
  event_data: Record<string, unknown>;
  occurred_at: string;
};

export type Animal = {
  id: string;
  tag: string;
  name: string | null;
  breed: string | null;
  sex: string | null;
  status: string | null;
  birth_date: string | null;
  weight: number | null;
  pregnant: boolean | null;
};

// Status labels for display
export const STATUS_ORDER = [
  'DRAFT', 'SUBMITTED', 'UNDERWRITING', 'ADDITIONAL_INFO_REQUIRED',
  'QUOTATION_AVAILABLE', 'AWAITING_ACCEPTANCE', 'PAYMENT_INITIATED',
  'PAYMENT_CONFIRMED', 'SETTLEMENT_PENDING', 'POLICY_ISSUANCE_PENDING',
  'POLICY_ISSUED', 'ACTIVE', 'EXPIRED', 'CANCELLED',
] as const;

export function statusIndex(status: string): number {
  const idx = STATUS_ORDER.indexOf(status as typeof STATUS_ORDER[number]);
  return idx === -1 ? 0 : idx;
}

export function isActiveStatus(status: string): boolean {
  return ['SUBMITTED', 'UNDERWRITING', 'QUOTATION_AVAILABLE', 'AWAITING_ACCEPTANCE',
    'PAYMENT_INITIATED', 'PAYMENT_CONFIRMED', 'SETTLEMENT_PENDING', 'POLICY_ISSUANCE_PENDING'].includes(status);
}

export async function fetchProducts(): Promise<InsuranceProduct[]> {
  await callProxy('products');
  const { data, error } = await supabase
    .from('insurance_products')
    .select('*')
    .eq('is_active', true)
    .order('name');
  if (error) throw new Error(error.message);
  return (data || []) as InsuranceProduct[];
}

export async function createApplication(
  farmId: string,
  productId: string,
  modelaProductId: string,
  proposer: Record<string, unknown>,
  farmDetails: Record<string, unknown>,
  veterinary: Record<string, unknown>,
  cover: Record<string, unknown>,
  declarations: Record<string, unknown>,
  animalIds: string[],
  animals: Animal[],
): Promise<string> {
  const { data: ref } = await supabase.rpc('generate_insurance_reference');
  const reference = ref as string;

  const idempotencyKey = `${reference}-${crypto.randomUUID()}`;

  const { data: app, error: appErr } = await supabase
    .from('insurance_applications')
    .insert({
      farm_id: farmId,
      product_id: productId,
      modela_product_id: modelaProductId,
      application_reference: reference,
      idempotency_key: idempotencyKey,
      proposer,
      farm_details: farmDetails,
      veterinary,
      cover,
      declarations,
      status: 'DRAFT',
    })
    .select('id')
    .single();

  if (appErr || !app) throw new Error(appErr?.message || 'Failed to create application');

  // Insert animal snapshots
  const animalRows = animalIds.map((animalId, i) => {
    const a = animals.find((x) => x.id === animalId);
    if (!a) return null;
    return {
      application_id: app.id,
      animal_id: animalId,
      tag: a.tag,
      name: a.name || '',
      breed: a.breed || '',
      sex: a.sex || '',
      birth_date: a.birth_date,
      weight: a.weight,
      sequence: i,
    };
  }).filter(Boolean);

  if (animalRows.length > 0) {
    const { error: animalErr } = await supabase
      .from('insurance_application_animals')
      .insert(animalRows);
    if (animalErr) throw new Error(animalErr.message);
  }

  return app.id;
}

export async function submitApplication(applicationId: string) {
  return callProxy('submit', { application_id: applicationId });
}

export async function uploadDocument(applicationId: string, filePath: string, fileName: string, fileSize: number) {
  const { data, error } = await supabase
    .from('insurance_documents')
    .insert({
      application_id: applicationId,
      document_type: 'signed_proposal',
      file_path: filePath,
      file_name: fileName,
      file_size: fileSize,
    })
    .select('id')
    .single();
  if (error) throw new Error(error.message);

  return callProxy('upload', { application_id: applicationId, document_id: data.id });
}

export async function requestQuote(applicationId: string) {
  return callProxy('request-quote', { application_id: applicationId });
}

export async function acceptAndPay(
  applicationId: string,
  acceptedTotal: number,
  feeAccepted: boolean,
  termsAccepted: boolean,
  acceptedQuoteRef: string,
) {
  return callProxy('pay', {
    application_id: applicationId,
    accepted_total: acceptedTotal,
    fee_accepted: feeAccepted,
    terms_accepted: termsAccepted,
    accepted_quote_ref: acceptedQuoteRef,
  });
}

export async function pollStatus(applicationId: string) {
  return callProxy('status', { application_id: applicationId });
}

export async function fetchEvents(applicationId: string) {
  return callProxy('events', { application_id: applicationId });
}

export async function checkConnection() {
  return callProxy('identity', {});
}

export type ConnectionReport = {
  authentication: { success: boolean; detail: string };
  identity: { success: boolean; detail: string; data?: Record<string, unknown> };
  products: { success: boolean; detail: string; count?: number; data?: unknown[] };
  connected: boolean;
  sandbox: boolean;
  timestamp: string;
  total_ms: number;
  debug?: { rawPath: string; action: string; credentialsConfigured: boolean };
};

export async function connectModela(): Promise<ConnectionReport> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const response = await fetch(`${PROXY_URL}/connect`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
      apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    },
    body: JSON.stringify({ action: "connect" }),
  });

  const data = await response.json().catch(() => null);
  if (!data) throw new Error(`Connection test failed — no response from server (HTTP ${response.status})`);
  if (!data.authentication) {
    const debugInfo = data.debug ? ` [action=${data.debug.action}, path=${data.debug.rawPath}]` : '';
    throw new Error(data.error || `Connection test failed (${response.status})${debugInfo}`);
  }
  return data as ConnectionReport;
}
