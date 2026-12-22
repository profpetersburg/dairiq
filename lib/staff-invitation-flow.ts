// The invitation is held only in memory, tied to the exact Auth session.
export type BoundStaffInvitation = { identity: string; code: string };
export function bindStaffInvitation(identity: string | null, sessionEmail: string | undefined, email: string, code: string): BoundStaffInvitation | null {
  if (!identity || !sessionEmail || sessionEmail.toLowerCase() !== email.trim().toLowerCase() || !/^[a-f0-9]{64}$/.test(code)) return null;
  return { identity, code };
}
export function invitationForSession(invitation: BoundStaffInvitation | null, identity: string | null): string | null {
  return identity && invitation?.identity === identity ? invitation.code : null;
}
export function isExistingSignup(errorCode?: string, identitiesCount?: number): boolean {
  return errorCode === 'user_already_exists' || errorCode === 'email_exists' || (!errorCode && identitiesCount === 0);
}
