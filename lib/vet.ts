import type { VetAppointmentAction } from '@/lib/vet-workspace';
import { supabase } from '@/lib/supabase';

export type VetVerificationStatus =
  | 'DRAFT' | 'PENDING' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'SUSPENDED' | 'DEACTIVATED';

export type VetDocumentType = 'REGISTRATION_CERTIFICATE' | 'QUALIFICATION' | 'ID_DOCUMENT' | 'OTHER';

export type VetDocumentStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export type VetProfile = {
  id: string;
  user_id: string;
  full_name: string | null;
  photo_path: string | null;
  phone: string | null;
  country: string | null;
  county: string | null;
  sub_county: string | null;
  town: string | null;
  registration_number: string | null;
  qualification: string | null;
  institution: string | null;
  year_of_qualification: number | null;
  specialisation: string | null;
  years_experience: number | null;
  areas_of_practice: string[] | null;
  bio: string | null;
  services_offered: string[] | null;
  preferred_locations: string[] | null;
  consultation_fee: number | null;
  emergency_available: boolean;
  availability_hours: string | null;
  verification_status: VetVerificationStatus;
  rejection_reason: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  updated_at: string;
  created_at: string;
};

export type VetDocument = {
  id: string;
  veterinarian_profile_id: string;
  document_type: VetDocumentType;
  storage_path: string;
  file_name: string;
  mime_type: string | null;
  file_size_bytes: number | null;
  status: VetDocumentStatus;
  review_notes: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
};

// Only a draft or a rejected application may still be edited. Once it is
// pending or under review the vet must not change it (and cannot re-submit).
const MARKETPLACE_EDITABLE_STATUSES: VetVerificationStatus[] = ['DRAFT', 'REJECTED'];

export function canEditVetProfile(status: VetVerificationStatus | undefined): boolean {
  return status === undefined || MARKETPLACE_EDITABLE_STATUSES.includes(status);
}

export function vetStatusTone(status: VetVerificationStatus): string {
  switch (status) {
    case 'APPROVED':
      return 'border-leaf-200 bg-leaf-50 text-leaf-700';
    case 'REJECTED':
    case 'SUSPENDED':
    case 'DEACTIVATED':
      return 'border-danger-500/25 bg-danger-50 text-danger-700';
    case 'PENDING':
    case 'UNDER_REVIEW':
      return 'border-gold-500/30 bg-gold-50 text-gold-700';
    default:
      return 'border-border bg-muted text-muted-foreground';
  }
}

export function docStatusTone(status: VetDocumentStatus): string {
  switch (status) {
    case 'APPROVED':
      return 'border-leaf-200 bg-leaf-50 text-leaf-700';
    case 'REJECTED':
      return 'border-danger-500/25 bg-danger-50 text-danger-700';
    default:
      return 'border-gold-500/30 bg-gold-50 text-gold-700';
  }
}

export const VET_DOCUMENT_TYPES: VetDocumentType[] = [
  'REGISTRATION_CERTIFICATE',
  'QUALIFICATION',
  'ID_DOCUMENT',
  'OTHER',
];

export const VET_AREAS_OF_PRACTICE = [
  'Herd Health',
  'Reproduction',
  'Dairy Nutrition',
  'Surgery',
  'Laboratory',
  'Poultry',
  'Other',
] as const;

export const VET_SERVICES_OFFERED = [
  'Routine Visits',
  'Emergency Call-out',
  'Vaccination',
  'AI Services',
  'Lab Testing',
  'Surgery',
  'Herd Health Planning',
  'Training',
] as const;

export const MAX_VET_DOC_BYTES = 10 * 1024 * 1024;

export async function fetchMyVetProfile(): Promise<VetProfile | null> {
  const { data, error } = await supabase.from('veterinarian_profiles').select('*').maybeSingle();
  if (error) throw error;
  return (data as VetProfile) ?? null;
}

export async function saveVetProfile(
  profile: Partial<VetProfile> & { user_id: string }
): Promise<VetProfile> {
  const { data, error } = await supabase
    .from('veterinarian_profiles')
    .upsert(profile, { onConflict: 'user_id' })
    .select()
    .single();
  if (error) throw error;
  return data as VetProfile;
}

export async function fetchVetDocuments(profileId: string): Promise<VetDocument[]> {
  const { data, error } = await supabase
    .from('veterinarian_documents')
    .select('*')
    .eq('veterinarian_profile_id', profileId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as VetDocument[];
}

/** Short-lived signed URL for a private vet document. */
export async function vetDocumentUrl(storagePath: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from('vet-documents').createSignedUrl(storagePath, 120);
  if (error) return null;
  return data?.signedUrl ?? null;
}

export async function submitVetApplication(userId: string): Promise<VetProfile> {
  const { data, error } = await supabase.rpc('submit_vet_application', { p_vet_user_id: userId });
  if (error) throw error;
  return data as VetProfile;
}

// ── Farm relationships & consultations ─────────────────────────────────────────

export type VetFarm = {
  id: string;
  farm_id: string;
  farm_name: string;
  farm_location: string | null;
  relationship_type: 'APPOINTMENT' | 'SERVICE_REQUEST' | 'TEMPORARY';
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'REVOKED' | 'ENDED';
  responded_at: string | null;
};

type VetFarmLabel = { farm_id: string; farm_name: string; farm_location: string | null };

export async function fetchVetFarmLabels(farmIds: string[]): Promise<Map<string, VetFarmLabel>> {
  if (farmIds.length === 0) return new Map();
  const { data, error } = await supabase.rpc('get_my_vet_farm_labels', { p_farm_ids: farmIds });
  if (error) throw error;
  return new Map(((data ?? []) as VetFarmLabel[]).map((farm) => [farm.farm_id, farm]));
}

export type VetConsultation = {
  id: string;
  farm_id: string;
  veterinarian_user_id: string;
  animal_id: string | null;
  scheduled_at: string;
  completed_at: string | null;
  reason: string;
  findings: string | null;
  status: 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | 'ENTERED_IN_ERROR';
  cancellation_reason: string | null;
  animals: { tag: string; name: string } | null;
  farms: { name: string } | null;
};

export type WithdrawalPeriod = {
  id: string;
  farm_id: string;
  animal_id: string;
  withdrawal_type: 'MILK' | 'MEAT';
  starts_on: string;
  ends_on: string;
  source_type: 'TREATMENT' | 'VACCINATION' | 'PROCEDURE';
  notes: string | null;
  animals: { tag: string; name: string } | null;
};

export type DiagnosisInput = {
  animal_id: string;
  diagnosis: string;
  severity: 'MILD' | 'MODERATE' | 'SEVERE' | 'CRITICAL';
  notes?: string;
};

export type TreatmentInput = {
  animal_id: string;
  drug_name: string;
  dosage?: string;
  route?: 'ORAL' | 'INJECTION' | 'TOPICAL' | 'INTRAMAMMARY' | 'INTRAUTERINE' | 'OTHER';
  frequency?: string;
  instructions?: string;
  withdrawal_days_milk?: number;
  withdrawal_days_meat?: number;
  product_manufacturer?: string;
  product_batch_number?: string;
};

export type VaccinationInput = {
  animal_id: string;
  vaccine_name: string;
  batch_number?: string;
  dose?: string;
  vaccination_date?: string;
  next_due_date?: string;
  withdrawal_days_milk?: number;
};

export type ProcedureInput = {
  animal_id: string;
  procedure_type: string;
  procedure_date?: string;
  outcome?: 'SUCCESSFUL' | 'COMPLICATION' | 'FAILED' | 'PENDING';
  notes?: string;
};

export type LabTestInput = {
  animal_id: string;
  lab_name?: string;
  sample_type?: string;
  test_name: string;
  result_text?: string;
  result_value?: number;
  result_unit?: string;
  is_abnormal?: boolean;
};

export type FollowupInput = {
  animal_id: string;
  followup_type: 'RECHECK' | 'MEDICATION_COMPLETE' | 'LAB_TEST' | 'OTHER';
  due_date: string;
  instructions?: string;
};

export async function fetchMyVetFarms(vetUserId: string): Promise<VetFarm[]> {
  const { data: links, error } = await supabase
    .from('farm_veterinarians')
    .select('id, farm_id, relationship_type, status, responded_at')
    .eq('veterinarian_user_id', vetUserId)
    .order('responded_at', { ascending: false });
  if (error) throw error;

  const rows = links ?? [];
  const labels = await fetchVetFarmLabels(Array.from(new Set(rows.map((row) => row.farm_id))));
  return rows.map((row) => {
    const farm = labels.get(row.farm_id);
    return {
      id: row.id,
      farm_id: row.farm_id,
      farm_name: farm?.farm_name?.trim() || 'Farm name unavailable',
      farm_location: farm?.farm_location ?? null,
      relationship_type: row.relationship_type,
      status: row.status,
      responded_at: row.responded_at,
    };
  });
}

export type VetFarmAnimalRecord = {
  id: string;
  farm_id: string;
  tag: string;
  name: string;
};

export type VetFarmHealthRecord = {
  id: string;
  farm_id: string;
  animal_id: string | null;
  date: string;
  event_type: string;
  description: string;
  vet: string | null;
  status: string;
  animals: { tag: string; name: string } | null;
};

/** Read-only herd register for farms where this veterinarian has an accepted relationship. */
export async function fetchVetFarmAnimals(farmIds: string[]): Promise<VetFarmAnimalRecord[]> {
  if (farmIds.length === 0) return [];
  const { data, error } = await supabase
    .from('animals')
    .select('id, farm_id, tag, name')
    .in('farm_id', farmIds)
    .order('tag')
    .limit(500);
  if (error) throw error;
  return (data ?? []) as VetFarmAnimalRecord[];
}

/** Read-only health timeline; clinical changes are recorded through the audited consultation workflow. */
export async function fetchVetFarmHealthRecords(farmIds: string[]): Promise<VetFarmHealthRecord[]> {
  if (farmIds.length === 0) return [];
  const { data, error } = await supabase
    .from('health_events')
    .select('id, farm_id, animal_id, date, event_type, description, vet, status, animals(tag, name)')
    .in('farm_id', farmIds)
    .order('date', { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []) as unknown as VetFarmHealthRecord[];
}

export async function fetchVetConsultations(farmIds: string[]): Promise<VetConsultation[]> {
  if (farmIds.length === 0) return [];
  const { data, error } = await supabase
    .from('vet_consultations')
    .select('*, animals(tag, name)')
    .in('farm_id', farmIds)
    .order('scheduled_at', { ascending: false })
    .limit(100);
  if (error) throw error;

  const rows = data ?? [];
  const labels = await fetchVetFarmLabels(Array.from(new Set(rows.map((row) => row.farm_id))));
  return rows.map((row) => ({
    ...row,
    farms: { name: labels.get(row.farm_id)?.farm_name ?? 'Farm name unavailable' },
  })) as unknown as VetConsultation[];
}

export async function createConsultation(input: {
  farm_id: string;
  veterinarian_user_id: string;
  animal_id: string | null;
  scheduled_at: string;
  reason: string;
}): Promise<VetConsultation> {
  const { data, error } = await supabase
    .from('vet_consultations')
    .insert(input)
    .select('*')
    .single();
  if (error) throw error;
  return data as unknown as VetConsultation;
}

export type ConsultationSaveResult = {
  consultation_id: string;
  health_event_ids: string[];
  withdrawal_period_ids: string[];
  animal_statuses: Record<string, string>;
};

export async function saveConsultation(params: {
  consultationId: string;
  findings: string;
  diagnoses: DiagnosisInput[];
  treatments: TreatmentInput[];
  vaccinations: VaccinationInput[];
  procedures: ProcedureInput[];
  labTests: LabTestInput[];
  followups: FollowupInput[];
  clientRequestId?: string;
}): Promise<ConsultationSaveResult> {
  // Clinical completion must be confirmed by the database. Do not report a queued
  // offline write as a completed consultation because that can trigger invoicing.
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('You are offline. Reconnect before completing this consultation; no clinical changes have been submitted.');
  }

  const { data, error } = await supabase.rpc('save_vet_consultation', {
    p_consultation_id: params.consultationId,
    p_findings: params.findings || null,
    p_diagnoses: params.diagnoses.length ? params.diagnoses : null,
    p_treatments: params.treatments.length ? params.treatments : null,
    p_vaccinations: params.vaccinations.length ? params.vaccinations : null,
    p_procedures: params.procedures.length ? params.procedures : null,
    p_lab_tests: params.labTests.length ? params.labTests : null,
    p_followups: params.followups.length ? params.followups : null,
    p_client_request_id: params.clientRequestId ?? null,
  });
  if (error) throw error;

  const { data: saved, error: verifyError } = await supabase
    .from('vet_consultations')
    .select('id, status')
    .eq('id', params.consultationId)
    .single();
  if (verifyError) throw verifyError;
  if (saved?.status !== 'COMPLETED') {
    throw new Error('The clinical record was submitted but the consultation is not yet marked completed. Refresh and retry.');
  }
  return data as ConsultationSaveResult;
}

export async function fetchFarmWithdrawals(farmId: string): Promise<WithdrawalPeriod[]> {
  const { data, error } = await supabase
    .from('animal_withdrawal_periods')
    .select('*, animals(tag, name)')
    .eq('farm_id', farmId)
    .order('ends_on', { ascending: false })
    .limit(100);
  if (error) throw error;
  return (data ?? []) as unknown as WithdrawalPeriod[];
}

// ── Service requests ─────────────────────────────────────────────────────────

export type VetServiceRequest = {
  id: string;
  farm_id: string;
  veterinarian_user_id: string;
  requested_by: string;
  service_type: string;
  priority: 'ROUTINE' | 'URGENT' | 'EMERGENCY';
  description: string | null;
  preferred_date: string | null;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'COMPLETED' | 'CANCELLED';
  response_note: string | null;
  responded_at: string | null;
  created_at: string;
  farms: { name: string } | null;
};

export type VetAppointment = {
  id: string;
  farm_id: string;
  veterinarian_user_id: string;
  service_request_id: string | null;
  consultation_id: string | null;
  animal_id: string | null;
  title: string;
  scheduled_at: string;
  duration_minutes: number;
  status: 'SCHEDULED' | 'CONFIRMED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW';
  notes: string | null;
  animals: { tag: string; name: string } | null;
  farms: { name: string } | null;
};

export async function fetchVetServiceRequests(
  filter: { vetUserId?: string; farmId?: string },
): Promise<VetServiceRequest[]> {
  let query = supabase
    .from('vet_service_requests')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);
  if (filter.vetUserId) query = query.eq('veterinarian_user_id', filter.vetUserId);
  if (filter.farmId) query = query.eq('farm_id', filter.farmId);
  const { data, error } = await query;
  if (error) throw error;
  const rows = data ?? [];
  const labels = await fetchVetFarmLabels(Array.from(new Set(rows.map((row) => row.farm_id))));
  return rows.map((row) => ({
    ...row,
    farms: { name: labels.get(row.farm_id)?.farm_name ?? 'Farm name unavailable' },
  })) as unknown as VetServiceRequest[];
}

export async function respondToServiceRequest(
  requestId: string,
  status: 'ACCEPTED' | 'DECLINED' | 'COMPLETED',
  responseNote?: string,
): Promise<void> {
  const { error } = await supabase
    .from('vet_service_requests')
    .update({
      status,
      response_note: responseNote ?? null,
      responded_at: new Date().toISOString(),
    })
    .eq('id', requestId);
  if (error) throw error;
}

export async function createServiceRequest(input: {
  farm_id: string;
  veterinarian_user_id: string;
  service_type: string;
  priority: VetServiceRequest['priority'];
  description?: string;
  preferred_date?: string;
}): Promise<VetServiceRequest> {
  const requestedBy = (await supabase.auth.getUser()).data.user?.id;
  const { data, error } = await supabase
    .from('vet_service_requests')
    .insert({ ...input, requested_by: requestedBy })
    .select('*')
    .single();
  if (error) throw error;
  return data as unknown as VetServiceRequest;
}

export async function cancelServiceRequest(requestId: string): Promise<void> {
  const { error } = await supabase
    .from('vet_service_requests')
    .update({ status: 'CANCELLED', responded_at: new Date().toISOString() })
    .eq('id', requestId);
  if (error) throw error;
}

// ── Appointments ─────────────────────────────────────────────────────────────

export async function fetchVetAppointments(
  filter: { vetUserId?: string; farmId?: string },
): Promise<VetAppointment[]> {
  let query = supabase
    .from('vet_appointments')
    .select('*, animals(tag, name)')
    .order('scheduled_at', { ascending: false })
    .limit(100);
  if (filter.vetUserId) query = query.eq('veterinarian_user_id', filter.vetUserId);
  if (filter.farmId) query = query.eq('farm_id', filter.farmId);
  const { data, error } = await query;
  if (error) throw error;
  const rows = data ?? [];
  const labels = await fetchVetFarmLabels(Array.from(new Set(rows.map((row) => row.farm_id))));
  return rows.map((row) => ({
    ...row,
    farms: { name: labels.get(row.farm_id)?.farm_name ?? 'Farm name unavailable' },
  })) as unknown as VetAppointment[];
}

export async function createAppointment(input: {
  farm_id: string;
  veterinarian_user_id: string;
  service_request_id?: string;
  animal_id?: string | null;
  title: string;
  scheduled_at: string;
  duration_minutes?: number;
  notes?: string;
}): Promise<VetAppointment> {
  const { data, error } = await supabase
    .from('vet_appointments')
    .insert(input)
    .select('*')
    .single();
  if (error) throw error;
  return data as unknown as VetAppointment;
}

export async function updateAppointmentStatus(
  appointmentId: string,
  status: VetAppointment['status'],
): Promise<void> {
  const { error } = await supabase
    .from('vet_appointments')
    .update({ status })
    .eq('id', appointmentId);
  if (error) throw error;
}

export async function changeVetAppointment(
  appointment: VetAppointment,
  action: VetAppointmentAction,
  scheduledAt?: string,
): Promise<Pick<VetAppointment, 'id' | 'status' | 'scheduled_at'> & { notification_queued: boolean }> {
  const { data, error } = await supabase.rpc('change_my_vet_appointment', {
    p_appointment_id: appointment.id,
    p_expected_status: appointment.status,
    p_expected_scheduled_at: appointment.scheduled_at,
    p_action: action,
    p_scheduled_at: scheduledAt ?? null,
  });
  if (error) throw error;
  if (!data) throw new Error('Appointment change was not returned.');
  return data as Pick<VetAppointment, 'id' | 'status' | 'scheduled_at'> & { notification_queued: boolean };
}

// ── Vet directory (farmers discover approved vets) ───────────────────────────

export type VetDirectoryEntry = {
  user_id: string;
  full_name: string | null;
  county: string | null;
  sub_county: string | null;
  town: string | null;
  specialisation: string | null;
  years_experience: number | null;
  areas_of_practice: string[] | null;
  services_offered: string[] | null;
  emergency_available: boolean;
  consultation_fee: number | null;
  photo_path: string | null;
};

export async function fetchVetDirectory(county?: string): Promise<VetDirectoryEntry[]> {
  let query = supabase
    .from('veterinarian_directory')
    .select('*')
    .order('full_name');
  if (county) query = query.eq('county', county);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as VetDirectoryEntry[];
}

export async function requestFarmVetConnection(
  farmId: string,
  vetUserId: string,
  relationshipType: 'APPOINTMENT' | 'SERVICE_REQUEST' | 'TEMPORARY',
): Promise<void> {
  const requestedBy = (await supabase.auth.getUser()).data.user?.id;
  if (!requestedBy) throw new Error('You must be signed in to request a veterinarian connection.');

  // farm_veterinarians has a unique key for farm + vet + relationship type.
  // Re-open a previously declined/ended request instead of attempting a duplicate insert.
  const { error } = await supabase.from('farm_veterinarians').upsert({
    farm_id: farmId,
    veterinarian_user_id: vetUserId,
    relationship_type: relationshipType,
    requested_by: requestedBy,
    status: 'PENDING',
    responded_at: null,
    revoked_at: null,
    revoked_by: null,
  }, {
    onConflict: 'farm_id,veterinarian_user_id,relationship_type',
  });
  if (error) throw error;
}

export async function fetchFarmVetLinks(farmId: string): Promise<{
  id: string;
  veterinarian_user_id: string;
  relationship_type: string;
  status: string;
  vet_name: string | null;
  vet_county: string | null;
  vet_phone: string | null;
}[]> {
  // farm_veterinarians intentionally has no FK to veterinarian_profiles.user_id.
  // Fetch the relationship rows and profiles separately rather than asking
  // PostgREST to infer a relationship that is not declared in the database.
  const { data: links, error: linksError } = await supabase
    .from('farm_veterinarians')
    .select('id, veterinarian_user_id, relationship_type, status, created_at')
    .eq('farm_id', farmId)
    .order('created_at', { ascending: false });
  if (linksError) throw linksError;

  const rows = links ?? [];
  const vetUserIds = Array.from(new Set(rows.map((row) => row.veterinarian_user_id)));
  if (vetUserIds.length === 0) {
    return rows.map((row) => ({
      id: row.id,
      veterinarian_user_id: row.veterinarian_user_id,
      relationship_type: row.relationship_type,
      status: row.status,
      vet_name: null,
      vet_county: null,
      vet_phone: null,
    }));
  }

  const { data: profiles, error: profilesError } = await supabase
    .from('veterinarian_relationship_profiles')
    .select('user_id, full_name, county, phone')
    .in('user_id', vetUserIds);
  if (profilesError) throw profilesError;

  const profileByUserId = new Map((profiles ?? []).map((profile) => [profile.user_id, profile]));
  return rows.map((row) => {
    const profile = profileByUserId.get(row.veterinarian_user_id);
    return {
      id: row.id,
      veterinarian_user_id: row.veterinarian_user_id,
      relationship_type: row.relationship_type,
      status: row.status,
      vet_name: profile?.full_name ?? null,
      vet_county: profile?.county ?? null,
      vet_phone: profile?.phone ?? null,
    };
  });
}

export async function respondToFarmVetLink(
  linkId: string,
  status: 'ACCEPTED' | 'DECLINED' | 'REVOKED' | 'ENDED',
): Promise<void> {
  const { error } = await supabase
    .from('farm_veterinarians')
    .update({ status, responded_at: new Date().toISOString() })
    .eq('id', linkId);
  if (error) throw error;
}

// ── Disease incidents ────────────────────────────────────────────────────────

export type DiseaseIncident = {
  id: string;
  farm_id: string;
  disease_name: string;
  reported_at: string;
  first_detected_on: string | null;
  severity: 'WATCH' | 'OUTBREAK' | 'RESOLVED';
  status: 'OPEN' | 'UNDER_CONTROL' | 'RESOLVED';
  affected_count: number;
  animal_ids: string[] | null;
  symptoms: string | null;
  reporting_veterinarian_user_id: string | null;
  notified_authorities: boolean;
  notes: string | null;
};

export async function fetchDiseaseIncidents(farmId: string): Promise<DiseaseIncident[]> {
  const { data, error } = await supabase
    .from('animal_disease_incidents')
    .select('*')
    .eq('farm_id', farmId)
    .order('reported_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return (data ?? []) as DiseaseIncident[];
}

export async function createDiseaseIncident(input: {
  farm_id: string;
  disease_name: string;
  first_detected_on?: string;
  severity: DiseaseIncident['severity'];
  affected_count: number;
  animal_ids?: string[];
  symptoms?: string;
  reporting_veterinarian_user_id?: string | null;
  notes?: string;
}): Promise<DiseaseIncident> {
  const { data, error } = await supabase
    .from('animal_disease_incidents')
    .insert(input)
    .select('*')
    .single();
  if (error) throw error;
  return data as unknown as DiseaseIncident;
}

export async function updateIncidentStatus(
  incidentId: string,
  status: DiseaseIncident['status'],
  severity?: DiseaseIncident['severity'],
  notifiedAuthorities?: boolean,
): Promise<void> {
  const updates: Record<string, unknown> = { status };
  if (severity) updates.severity = severity;
  if (notifiedAuthorities !== undefined) updates.notified_authorities = notifiedAuthorities;
  const { error } = await supabase
    .from('animal_disease_incidents')
    .update(updates)
    .eq('id', incidentId);
  if (error) throw error;
}

// ── Client-callable alert wrapper (appointments etc.) ────────────────────────

export async function raiseVetAlert(
  farmId: string,
  alertType: 'vet_appointment' | 'vet_service_request' | 'vet_outbreak' | 'vet_consultation_complete' | 'vet_withdrawal',
  subject: string,
  message: string,
): Promise<void> {
  const { error } = await supabase.rpc('raise_vet_alert', {
    p_farm_id: farmId,
    p_alert_type: alertType,
    p_subject: subject,
    p_message: message,
  });
  if (error) throw error;
}

// ── Veterinary clinics and administration-based withdrawal tracking ─────────

export type VetClinicRole =
  | 'OWNER' | 'CLINIC_ADMIN' | 'VETERINARIAN' | 'NURSE' | 'RECEPTIONIST';

export type VetClinic = {
  id: string;
  legal_name: string;
  display_name: string;
  registration_number: string | null;
  country: string;
  county: string | null;
  town: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  logo_path: string | null;
  status: 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
  created_by: string;
  created_at: string;
  updated_at: string;
};

export type VetClinicMembership = {
  id: string;
  clinic_id: string;
  user_id: string;
  role: VetClinicRole;
  status: 'INVITED' | 'ACTIVE' | 'SUSPENDED' | 'LEFT';
  invited_by: string | null;
  joined_at: string | null;
  created_at: string;
};

export type CreateVetClinicInput = {
  legalName: string;
  displayName: string;
  registrationNumber?: string;
  country?: string;
  county?: string;
  town?: string;
  phone?: string;
  email?: string;
};

/** Creates a clinic and its initial OWNER membership in one database transaction. */
export async function createVetClinic(input: CreateVetClinicInput): Promise<string> {
  const { data, error } = await supabase.rpc('create_vet_clinic', {
    p_legal_name: input.legalName,
    p_display_name: input.displayName,
    p_registration_number: input.registrationNumber ?? null,
    p_country: input.country ?? 'Kenya',
    p_county: input.county ?? null,
    p_town: input.town ?? null,
    p_phone: input.phone ?? null,
    p_email: input.email ?? null,
  });
  if (error) throw error;
  return data as string;
}

export async function fetchMyVetClinics(): Promise<VetClinic[]> {
  const { data, error } = await supabase
    .from('vet_clinics')
    .select('*, vet_clinic_memberships!inner(user_id, role, status)')
    .eq('vet_clinic_memberships.user_id', (await supabase.auth.getUser()).data.user?.id ?? '')
    .eq('vet_clinic_memberships.status', 'ACTIVE')
    .order('display_name');
  if (error) throw error;
  return (data ?? []) as unknown as VetClinic[];
}

export async function fetchVetClinicMemberships(clinicId: string): Promise<VetClinicMembership[]> {
  const { data, error } = await supabase
    .from('vet_clinic_memberships')
    .select('*')
    .eq('clinic_id', clinicId)
    .order('created_at');
  if (error) throw error;
  return (data ?? []) as VetClinicMembership[];
}

export type RecordTreatmentAdministrationInput = {
  treatmentId: string;
  administeredAt?: string;
  doseGiven?: string;
  doseUnit?: string;
  productBatchNumber?: string;
  notes?: string;
};

/**
 * Records a real dose through the server-side RPC. Milk and meat withdrawal
 * periods are calculated independently from the administration timestamp.
 */
export async function recordTreatmentAdministration(
  input: RecordTreatmentAdministrationInput,
): Promise<string> {
  const { data, error } = await supabase.rpc('record_treatment_administration', {
    p_treatment_id: input.treatmentId,
    p_administered_at: input.administeredAt ?? new Date().toISOString(),
    p_dose_given: input.doseGiven ?? null,
    p_dose_unit: input.doseUnit ?? null,
    p_product_batch_number: input.productBatchNumber ?? null,
    p_notes: input.notes ?? null,
  });
  if (error) throw error;
  return data as string;
}

export type VetClinicBranch = {
  id: string;
  clinic_id: string;
  name: string;
  country: string;
  county: string | null;
  town: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  is_primary: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export async function fetchVetClinicBranches(clinicId: string): Promise<VetClinicBranch[]> {
  const { data, error } = await supabase
    .from('vet_clinic_branches')
    .select('*')
    .eq('clinic_id', clinicId)
    .eq('is_active', true)
    .order('is_primary', { ascending: false })
    .order('name');
  if (error) throw error;
  return (data ?? []) as VetClinicBranch[];
}

export async function createVetClinicBranch(input: {
  clinicId: string;
  name: string;
  country?: string;
  county?: string;
  town?: string;
  address?: string;
  phone?: string;
  email?: string;
  isPrimary?: boolean;
}): Promise<VetClinicBranch> {
  const { data, error } = await supabase
    .from('vet_clinic_branches')
    .insert({
      clinic_id: input.clinicId,
      name: input.name,
      country: input.country ?? 'Kenya',
      county: input.county ?? null,
      town: input.town ?? null,
      address: input.address ?? null,
      phone: input.phone ?? null,
      email: input.email ?? null,
      is_primary: input.isPrimary ?? false,
    })
    .select('*')
    .single();
  if (error) throw error;
  return data as VetClinicBranch;
}

export type VetTreatmentRecord = {
  id: string;
  farm_id: string;
  animal_id: string;
  consultation_id: string | null;
  drug_name: string;
  dosage: string | null;
  route: string | null;
  frequency: string | null;
  duration_days: number | null;
  instructions: string | null;
  status: 'PRESCRIBED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
  withdrawal_days_milk: number | null;
  withdrawal_days_meat: number | null;
  product_manufacturer: string | null;
  product_batch_number: string | null;
  prescribed_at: string;
  animals: { tag: string; name: string } | null;
  farms: { name: string } | null;
};

export async function fetchVetTreatments(farmIds: string[]): Promise<VetTreatmentRecord[]> {
  if (farmIds.length === 0) return [];
  const { data, error } = await supabase
    .from('animal_treatments')
    .select('*, animals(tag, name)')
    .in('farm_id', farmIds)
    .in('status', ['PRESCRIBED', 'ACTIVE'])
    .order('prescribed_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  const rows = data ?? [];
  const labels = await fetchVetFarmLabels(Array.from(new Set(rows.map((row) => row.farm_id))))
    .catch(() => new Map<string, VetFarmLabel>());
  return rows.map((row) => {
    const name = labels.get(row.farm_id)?.farm_name?.trim();
    return { ...row, farms: name ? { name } : null };
  }) as unknown as VetTreatmentRecord[];
}



