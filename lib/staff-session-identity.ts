/** UI invalidation only. Authorization is always decided by the workspace RPC. */
export function staffSessionIdentity(session: { user: { id: string }; access_token: string } | null): string | null {
  if (!session) return null;
  try {
    const encoded = session.access_token.split('.')[1];
    const claims = JSON.parse(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')));
    if (typeof claims.session_id === 'string' && claims.session_id) {
      return `${session.user.id}:${claims.session_id}`;
    }
  } catch {
    // If the token format is unexpected, invalidate on any token replacement.
  }
  return `${session.user.id}:${session.access_token}`;
}
