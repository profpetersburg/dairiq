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
    const baseMsg = data?.error || `Request failed (${response.status})`;
    if (data?.missing_documents && Array.isArray(data.missing_documents) && data.missing_documents.length > 0) {
      throw new Error(`${baseMsg} — missing documents: ${data.missing_documents.join(', ')}`);
    }
    if (data?.field_errors && typeof data.field_errors === 'object') {
      const fieldMsgs = Object.entries(data.field_errors as Record<string, unknown>)
        .map(([field, errors]) => `${field}: ${Array.isArray(errors) ? errors.join(', ') : String(errors)}`)
        .join('; ');
      throw new Error(`${baseMsg} — ${fieldMsgs}`);
    }
    if (data?.detail) {
      throw new Error(`${baseMsg} — ${data.detail}`);
    }
    throw new Error(baseMsg);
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
  proposal_signed: boolean;
  signed_by_user_id: string | null;
  signed_by_name: string | null;
  signed_at: string | null;
  signature_application_reference: string | null;
  proposal_signature_fingerprint: string | null;
  unsigned_proposal_path: string | null;
  signed_proposal_path: string | null;
  signature_method: string | null;
  created_at: string;
  updated_at: string;
};

export type InsuranceAnimal = {
  id: string;
  application_id: string;
  animal_id: string | null;
  reference: string;
  tag: string;
  name: string;
  breed: string;
  sex: string;
  birth_date: string | null;
  age_months: number | null;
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
  partner_fee: number | null;
  fee_tax: number | null;
  total_payable: number | null;
  accepted_total: number | null;
  accepted_quote_ref: string | null;
  exclusions: unknown[];
  policy_conditions: Record<string, unknown> | null;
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
  rfid: string | null;
  group_name: string | null;
};

// Status labels for display
export const STATUS_ORDER = [
  'DRAFT', 'SUBMITTED', 'UNDERWRITING', 'ADDITIONAL_INFO_REQUIRED',
  'QUOTATION_AVAILABLE', 'AWAITING_ACCEPTANCE', 'PAYMENT_INITIATED',
  'PAYMENT_CONFIRMED', 'SETTLEMENT_PENDING', 'POLICY_ISSUANCE_PENDING',
  'POLICY_ISSUED', 'ACTIVE', 'PAYMENT_UNCERTAIN', 'PAYMENT_FAILED',
  'REFUND_PENDING', 'REFUNDED', 'REFERRED', 'EXPIRED', 'CANCELLED',
] as const;

export function statusIndex(status: string): number {
  const idx = STATUS_ORDER.indexOf(status as typeof STATUS_ORDER[number]);
  return idx === -1 ? 0 : idx;
}

export function isActiveStatus(status: string): boolean {
  return ['SUBMITTED', 'UNDERWRITING', 'QUOTATION_AVAILABLE', 'AWAITING_ACCEPTANCE',
    'PAYMENT_INITIATED', 'PAYMENT_CONFIRMED', 'SETTLEMENT_PENDING', 'POLICY_ISSUANCE_PENDING', 'POLICY_ISSUED', 'PAYMENT_UNCERTAIN', 'REFUND_PENDING'].includes(status);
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

export type AnimalEntry = {
  animal_id: string | null;
  reference: string;
  tag: string;
  name: string;
  breed: string;
  sex: string;
  birth_date: string | null;
  age_months: number | null;
  weight: number | null;
  declared_value: number | null;
  health_status: string;
};

export async function createApplication(
  farmId: string,
  productId: string,
  modelaProductId: string,
  proposer: Record<string, unknown>,
  farmDetails: Record<string, unknown>,
  veterinary: Record<string, unknown>,
  riskHistory: Record<string, unknown>,
  cover: Record<string, unknown>,
  declarations: Record<string, unknown>,
  animalEntries: AnimalEntry[],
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
      risk_history: riskHistory,
      cover,
      declarations,
      status: 'DRAFT',
    })
    .select('id')
    .single();

  if (appErr || !app) throw new Error(appErr?.message || 'Failed to create application');

  if (animalEntries.length > 0) {
    const animalRows = animalEntries.map((a, i) => ({
      application_id: app.id,
      animal_id: a.animal_id,
      reference: a.reference,
      tag: a.tag,
      name: a.name,
      breed: a.breed,
      sex: a.sex,
      birth_date: a.birth_date,
      age_months: a.age_months,
      weight: a.weight,
      declared_value: a.declared_value,
      health_status: a.health_status,
      sequence: i,
    }));
    const { error: animalErr } = await supabase
      .from('insurance_application_animals')
      .insert(animalRows);
    if (animalErr) throw new Error(animalErr.message);
  }

  return app.id;
}

export async function updateApplicationDraft(
  applicationId: string,
  fields: {
    proposer: Record<string, unknown>;
    farm_details: Record<string, unknown>;
    veterinary: Record<string, unknown>;
    risk_history: Record<string, unknown>;
    cover: Record<string, unknown>;
    declarations: Record<string, unknown>;
  },
): Promise<void> {
  const { error } = await supabase
    .from('insurance_applications')
    .update({
      proposer: fields.proposer,
      farm_details: fields.farm_details,
      veterinary: fields.veterinary,
      risk_history: fields.risk_history,
      cover: fields.cover,
      declarations: fields.declarations,
      updated_at: new Date().toISOString(),
    })
    .eq('id', applicationId);
  if (error) throw new Error(error.message);
}

export async function replaceApplicationAnimals(
  applicationId: string,
  animalEntries: AnimalEntry[],
): Promise<void> {
  await supabase.from('insurance_application_animals').delete().eq('application_id', applicationId);
  if (animalEntries.length > 0) {
    const rows = animalEntries.map((a, i) => ({
      application_id: applicationId,
      animal_id: a.animal_id,
      reference: a.reference,
      tag: a.tag,
      name: a.name,
      breed: a.breed,
      sex: a.sex,
      birth_date: a.birth_date,
      age_months: a.age_months,
      weight: a.weight,
      declared_value: a.declared_value,
      health_status: a.health_status,
      sequence: i,
    }));
    const { error } = await supabase.from('insurance_application_animals').insert(rows);
    if (error) throw new Error(error.message);
  }
}

export async function fetchApplicationAnimals(applicationId: string): Promise<InsuranceAnimal[]> {
  const { data, error } = await supabase
    .from('insurance_application_animals')
    .select('*')
    .eq('application_id', applicationId)
    .order('sequence');
  if (error) throw new Error(error.message);
  return (data || []) as InsuranceAnimal[];
}

export async function fetchDraftApplications(farmId: string): Promise<InsuranceApplication[]> {
  const { data, error } = await supabase
    .from('insurance_applications')
    .select('*')
    .eq('farm_id', farmId)
    .eq('status', 'DRAFT')
    .order('updated_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data || []) as InsuranceApplication[];
}

export async function submitApplication(applicationId: string) {
  return callProxy('submit', { application_id: applicationId });
}

export type InsuranceDocument = {
  id: string;
  application_id: string;
  document_type: string;
  file_path: string;
  file_name: string;
  file_size: number | null;
  mime_type: string;
  modela_document_id: string | null;
  uploaded_to_modela_at: string | null;
  upload_status: string;
  rejection_reason: string | null;
  modela_idempotency_key: string | null;
  created_at: string;
};

export const REQUIRED_DOCUMENT_TYPES = [
  'identity',
  'kra_pin',
  'veterinary_health',
  'signed_proposal',
  'vaccination',
] as const;

export const DOCUMENT_LABELS: Record<string, string> = {
  identity: 'National ID / Identity document',
  kra_pin: 'KRA PIN certificate',
  veterinary_health: 'Veterinary health certificate',
  signed_proposal: 'Signed proposal form',
  vaccination: 'Vaccination records',
};

export async function uploadDocument(
  applicationId: string,
  filePath: string,
  fileName: string,
  fileSize: number,
  documentType: string,
): Promise<InsuranceDocument> {
  const { data, error } = await supabase
    .from('insurance_documents')
    .insert({
      application_id: applicationId,
      document_type: documentType,
      file_path: filePath,
      file_name: fileName,
      file_size: fileSize,
      upload_status: 'pending',
    })
    .select('*')
    .single();
  if (error) throw new Error(error.message);

  try {
    await callProxy('upload', { application_id: applicationId, document_id: data.id });
  } catch (err) {
    // If the upload fails, the document record stays in 'pending' status
    // with the rejection reason set. The user can retry, which will reuse
    // the same document_id (and thus the same idempotency key on the server).
    throw err;
  }
  return data as InsuranceDocument;
}

export async function retryDocumentUpload(
  applicationId: string,
  documentId: string,
): Promise<void> {
  await callProxy('upload', { application_id: applicationId, document_id: documentId });
}

export async function fetchDocuments(applicationId: string): Promise<InsuranceDocument[]> {
  const { data, error } = await supabase
    .from('insurance_documents')
    .select('*')
    .eq('application_id', applicationId)
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  return (data || []) as InsuranceDocument[];
}

export async function deleteDocument(documentId: string): Promise<void> {
  const { error } = await supabase
    .from('insurance_documents')
    .delete()
    .eq('id', documentId);
  if (error) throw new Error(error.message);
}

export async function getDocumentUploadUrl(filePath: string): Promise<string> {
  const { data, error } = await supabase
    .storage
    .from('insurance-documents')
    .createSignedUrl(filePath, 300);
  if (error || !data?.signedUrl) throw new Error('Could not generate document preview URL');
  return data.signedUrl;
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
    partner_fee_accepted: feeAccepted,
    terms_accepted: termsAccepted,
    accepted_quote_ref: acceptedQuoteRef,
  });
}

/** Advance a synthetic Modela sandbox order by exactly one verified lifecycle stage. */
export async function advanceSandboxLifecycle(applicationId: string, nextState: string) {
  return callProxy('advance', {
    application_id: applicationId,
    next_state: nextState,
  });
}

/** Backwards-compatible payment confirmation helper. */
export async function advanceSandboxPayment(applicationId: string) {
  return advanceSandboxLifecycle(applicationId, 'payment_received');
}

export async function pollStatus(applicationId: string) {
  return callProxy('status', { application_id: applicationId });
}

export type PollResponse = {
  sandbox: boolean;
  order: Record<string, unknown>;
  events: Array<Record<string, unknown>>;
  application_status: string;
  modela_status: string;
  carrier_request_status: string | null;
  status_message: string | null;
  quote_available: boolean;
  quote: InsuranceQuote | null;
  poll_interval_ms: number;
};

export async function pollOrder(applicationId: string): Promise<PollResponse> {
  return callProxy('poll', { application_id: applicationId }) as Promise<PollResponse>;
}

export async function fetchEvents(applicationId: string) {
  return callProxy('events', { application_id: applicationId });
}

export const EVENT_KIND_LABELS: Record<string, string> = {
  submitted: 'Application submitted',
  document_received: 'Document received',
  carrier_request_queued: 'Insurer quote request queued',
  carrier_request_sent: 'Insurer quote request sent',
  carrier_quote_received: 'Insurer quote received',
  carrier_quote_declined: 'Insurer declined to quote',
  additional_info_required: 'Additional information required',
  payment_initiated: 'Payment initiated',
  payment_confirmed: 'Payment confirmed',
  policy_issued: 'Policy issued',
};

export function formatEventLabel(eventType: string): string {
  return EVENT_KIND_LABELS[eventType] || eventType.replace(/_/g, ' ');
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
