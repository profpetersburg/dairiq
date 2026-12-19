/** Shared, side-effect-free vet workspace rules. */
export function vetLandingRedirect(pathname: string, vetOnly: boolean, onboardingIncomplete: boolean): string | null {
  if (!vetOnly || pathname === '/app/verify-2fa' || pathname === '/app/vet'
    || pathname.startsWith('/app/vet/') || pathname === '/app/settings'
    || pathname.startsWith('/app/help') || pathname.startsWith('/app/contact')) return null;
  return onboardingIncomplete ? '/app/vet/onboarding' : '/app/vet';
}

type ConversationLabelInput = {
  id: string;
  farms?: { name: string } | null;
  veterinarian_profiles?: { full_name: string | null } | null;
  subject?: string | null;
  animals?: { tag: string; name: string } | null;
};
type ConversationRole = 'FARM' | 'VET';

export function conversationLabel(c: ConversationLabelInput, role: ConversationRole, fallback: string): string {
  const name = role === 'VET' ? c.farms?.name : c.veterinarian_profiles?.full_name;
  return name?.trim() || c.subject?.trim() || `${fallback} · ${c.id.slice(0, 6)}`;
}

export function conversationMatches(c: ConversationLabelInput, role: ConversationRole, fallback: string, search: string): boolean {
  const q = search.trim().toLocaleLowerCase();
  return [conversationLabel(c, role, fallback), c.subject, c.animals?.tag, c.animals?.name,
    role === 'FARM' ? c.farms?.name : undefined]
    .some((value) => value?.toLocaleLowerCase().includes(q));
}

export type VetAppointmentAction = 'confirm' | 'reschedule' | 'cancel';
export function appointmentActions(status: string): VetAppointmentAction[] {
  if (status === 'SCHEDULED') return ['confirm', 'reschedule', 'cancel'];
  if (status === 'CONFIRMED') return ['reschedule', 'cancel'];
  return [];
}

export function localAppointmentInput(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
    : '';
}
