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
export type FarmSignupDraft = { id: string; name: string; county: string; town: string; plan?: string; cycle?: string };
export function parseFarmSignupDraft(value: unknown): FarmSignupDraft | null {
  if (!value || typeof value !== 'object') return null;
  const x = value as Record<string, unknown>;
  if (typeof x.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x.id)
    || typeof x.name !== 'string' || !x.name.trim() || x.name.length > 200 || typeof x.county !== 'string' || typeof x.town !== 'string') return null;
  return { id: x.id, name: x.name.trim(), county: x.county, town: x.town, ...(typeof x.plan === 'string' && /^[0-9a-f-]{36}$/i.test(x.plan) ? {plan:x.plan}:{}), ...(x.cycle==='annual'||x.cycle==='monthly' ? {cycle:x.cycle}:{}) };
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
