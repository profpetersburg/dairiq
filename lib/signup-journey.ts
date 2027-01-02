export type SignupIntent = 'farmer' | 'driver' | 'supplier' | 'veterinarian';
export function signupIntent(value: unknown): SignupIntent | null {
  return value === 'farmer' || value === 'driver' || value === 'supplier' || value === 'veterinarian' ? value : null;
}
export function signupDestination(intent: SignupIntent | null) {
  return intent === 'driver' ? '/app/driver' : intent === 'supplier' ? '/app/supplier/onboarding' :
    intent === 'veterinarian' ? '/app/vet/onboarding' : intent === 'farmer' ? '/app/farm-onboarding' : '/app/dashboard';
}
// Role hints select a UI only. Profile rows and existing server policies decide access.
export function standalonePartner(input: { profile: boolean; intent: SignupIntent | null; role: 'supplier' | 'veterinarian'; path: string; hasOtherWorkspace: boolean; admin: boolean }) {
  if (input.admin || input.hasOtherWorkspace) return false;
  const root = input.role === 'supplier' ? '/app/supplier' : '/app/vet';
  return input.profile || input.intent === input.role || (!input.intent && (input.path === root || input.path.startsWith(root + '/')));
}
export function partnerLandingRedirect(path: string, root: '/app/vet' | '/app/supplier', dedicated: boolean, approved: boolean, hash = ''): string | null {
  if (!dedicated || path === '/app/verify-2fa') return null;
  if (path === '/app/settings' && hash === '#vet-profile' && root === '/app/vet') return root + '/onboarding';
  if (path === '/app/settings' || path.startsWith('/app/settings/')) return root + '/settings';
  if (path === root + '/onboarding' || path === root + '/settings') return null;
  if (approved && (path === root || path.startsWith(root + '/'))) return null;
  return approved ? root : root + '/onboarding';
}
export function pendingPartnerTour(role: 'supplier' | 'veterinarian', status: string | null | undefined) {
  return role === 'supplier' ? status === 'PENDING_VERIFICATION' : status === 'PENDING' || status === 'UNDER_REVIEW';
}
export function farmerLandingRedirect(path: string, needsFarm: boolean): string | null {
  return needsFarm && path !== '/app/farm-onboarding' && path !== '/app/verify-2fa' ? '/app/farm-onboarding' : null;
}
// Contact information only: never use this user-editable metadata for sign-in, MFA,
// permissions, payment destinations, or as proof of phone ownership.
export const FARMER_CONTACT_PHONE_KEY = 'dairiq_farmer_contact_phone';
export function normalizeKenyanMobile(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 30 || !/^[+\d\s()-]+$/.test(value)) return null;
  const compact = value.replace(/[\s()-]/g, '');
  const match = /^(?:\+?254|0)([17]\d{8})$/.exec(compact);
  return match ? '+254' + match[1] : null;
}
export function farmerContactPhone(metadata: unknown): string {
  if (!metadata || typeof metadata !== 'object') return '';
  return normalizeKenyanMobile((metadata as Record<string, unknown>)[FARMER_CONTACT_PHONE_KEY]) ?? '';
}
export type FarmSignupDraft = { id: string; name: string; county: string; town: string; contactPhone?: string; location?: string; plan?: string; cycle?: string; resumeOnly?: boolean; savedAt?: string };
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function parseFarmSignupDraft(value: unknown): FarmSignupDraft | null {
  if (!value || typeof value !== 'object') return null;
  const x = value as Record<string, unknown>;
  if (typeof x.id !== 'string' || !uuidV4.test(x.id)
    || typeof x.name !== 'string' || x.name.length > 200 || typeof x.county !== 'string' || typeof x.town !== 'string'
    || x.county.length > 120 || x.town.length > 120) return null;
  return { id: x.id, name: x.name.trim(), county: x.county, town: x.town,
    ...(typeof x.contactPhone === 'string' && x.contactPhone.length <= 30 ? {contactPhone:x.contactPhone}:{}),
    ...(typeof x.location === 'string' && x.location.length <= 250 ? { location:x.location.trim() } : {}),
    ...(typeof x.plan === 'string' && /^[0-9a-f-]{36}$/i.test(x.plan) ? {plan:x.plan}:{}),
    ...(x.cycle==='annual'||x.cycle==='monthly' ? {cycle:x.cycle}:{}),
    ...(typeof x.resumeOnly==='boolean' ? {resumeOnly:x.resumeOnly}:{}),
    ...(typeof x.savedAt==='string' && Number.isFinite(Date.parse(x.savedAt)) ? {savedAt:x.savedAt}:{}) };
}
// Original full signup drafts can complete automatically. Partial recovery drafts
// are deliberately reviewable and explicit submission is required, even when full.
export function farmDraftFromMetadata(metadata: unknown, id: string): FarmSignupDraft | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const original=metadata as Record<string,unknown>;
  const nested=original.dairiq_farm_setup && typeof original.dairiq_farm_setup==='object' ? original.dairiq_farm_setup as Record<string,unknown> : {};
  const x:Record<string,unknown>={...original, ...(typeof nested.name==='string'?{farm_name:nested.name}:{}), ...(typeof nested.county==='string'?{farm_county:nested.county}:{}), ...(typeof nested.town==='string'?{farm_town:nested.town}:{}), ...(typeof nested.location==='string'?{farm_location:nested.location}:{})};
  const existing=parseFarmSignupDraft(original.dairiq_farm_setup);
  if(existing)return existing;
  if(!uuidV4.test(id))return null;
  const field=(keys:string[],max:number)=>{for(const key of keys){const v=x[key];if(typeof v==='string'&&v.trim()&&v.trim().length<=max)return v.trim()}return ''};
  const name=field(['farm_name','farmName'],200),county=field(['farm_county','farmCounty','county'],120),town=field(['farm_town','farmTown','town'],120),location=field(['farm_location','farmLocation','location'],250);
  if(!name&&!county&&!town&&!location)return null;
  return {id,name,county,town,...(location?{location}:{}),resumeOnly:true};
}
export function preferFarmDraft(remote:FarmSignupDraft|null,local:FarmSignupDraft|null):FarmSignupDraft|null {
  if(!local)return remote;
  if(!remote)return local;
  if(local.id!==remote.id)return remote;
  return Date.parse(local.savedAt??'')>(Date.parse(remote.savedAt??'')||0)?local:remote;
}
export function farmDraftFingerprint(draft:FarmSignupDraft|null):string {
  if(!draft)return '';
  return JSON.stringify([draft.id,draft.name,draft.county,draft.town,draft.contactPhone??'',draft.location??'',draft.plan??'',draft.cycle??'',draft.resumeOnly===true]);
}
export function shouldAutoFinishFarmDraft(draft:FarmSignupDraft|null,valid:boolean):boolean {
  return Boolean(draft&&draft.resumeOnly!==true&&valid);
}
export function farmSignupDestination(draft: FarmSignupDraft | null) {
  return draft?.plan ? '/app/settings?plan=' + encodeURIComponent(draft.plan) + (draft.cycle ? '&cycle=' + draft.cycle : '') : '/app/dashboard';
}

// An account may be confirmed but have no persisted role row (older or interrupted signup).
// This is a UI recovery decision only; it does not grant any workspace or permission.
export function needsSignupRecovery(hasWorkspace: boolean, intent: SignupIntent | null, path: string) {
  return !hasWorkspace && (!intent || path === '/app/resume-onboarding');
}
export function signupRoleHint(path: string): SignupIntent | null {
  if (path === '/app/driver' || path.startsWith('/app/driver/')) return 'driver';
  if (path === '/app/supplier' || path.startsWith('/app/supplier/')) return 'supplier';
  if (path === '/app/vet' || path.startsWith('/app/vet/')) return 'veterinarian';
  if (path === '/app/farm-onboarding') return 'farmer';
  return null;
}
export function recoveryRedirect(path: string, needsRecovery: boolean): string | null {
  if (!needsRecovery || path === '/app/resume-onboarding' || path === '/app/verify-2fa') return null;
  const hinted = signupRoleHint(path);
  return '/app/resume-onboarding' + (hinted ? '?intent=' + hinted : '');
}
// Resume only from durable data; any failed/unknown lookup must stay on the form.
export function supplierResumeStep(status: string, detailsSaved: boolean, documentsSaved: boolean, payoutSaved: boolean): number {
  if (status === 'PENDING_VERIFICATION' || status === 'APPROVED' || status === 'SUSPENDED') return 3;
  if (status === 'REJECTED' || status === 'EXPIRED' || !detailsSaved) return 0;
  return !documentsSaved ? 1 : !payoutSaved ? 2 : 3;
}
export function vetResumeStep(status: string, detailsSaved: boolean, documentsSaved: boolean): number {
  if (status === 'PENDING' || status === 'UNDER_REVIEW' || status === 'APPROVED' || status === 'SUSPENDED' || status === 'DEACTIVATED') return 2;
  if (status === 'REJECTED' || !detailsSaved) return 0;
  return documentsSaved ? 2 : 1;
}

// Older referral signups captured the exact selected account type before the explicit
// onboarding hint was introduced. Use it only to resume navigation; this does not
// grant a role or change the immutable server-side referral/commission record.
export function signupIntentFromMetadata(metadata: unknown): SignupIntent | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const record = metadata as Record<string, unknown>;
  const explicit = signupIntent(record.dairiq_signup_intent);
  if (explicit) return explicit;
  const referral = record.dairiq_staff_referral;
  if (!referral || typeof referral !== 'object') return null;
  const captured = referral as Record<string, unknown>;
  if (typeof captured.code !== 'string' || !captured.code.trim()) return null;
  return captured.type === 'vet' ? 'veterinarian' : signupIntent(captured.type);
}
