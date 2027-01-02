// A single, fixed destination for subscription reminder links, never an
// arbitrary return URL. Entry selection is not an access or role grant.
export const SUBSCRIPTION_REMINDER_PATH = '/app/settings?destination=subscription#subscription';
export const SUBSCRIPTION_REMINDER_QUERY = 'destination=subscription';
export function subscriptionReminderRequested(destination: unknown, signupIntent?: unknown, inviteToken?: unknown): boolean {
  return destination === 'subscription' && !signupIntent && !inviteToken;
}
export function isSubscriptionReminderEntry(pathname: string, search: string): boolean {
  return pathname === '/app/settings' && subscriptionReminderRequested(new URLSearchParams(search).get('destination'));
}
export function subscriptionReminderAccessRedirect(requested: boolean, hasFarm: boolean, canManage: boolean): string | null {
  return requested && !(hasFarm && canManage) ? '/app/dashboard' : null;
}
