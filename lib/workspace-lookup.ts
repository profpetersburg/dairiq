export type WorkspaceLookupFailure = 'session' | 'lookup';

// Null data is a valid "no profile" outcome only if the request succeeded.
export function requireWorkspaceLookup<T>(result: { data: T; error: unknown }): T {
  if (result.error) throw result.error;
  return result.data;
}

export function classifyWorkspaceLookupFailure(error: unknown): WorkspaceLookupFailure {
  const detail = error && typeof error === 'object' ? error as { message?: string; code?: string } : null;
  const message = typeof error === 'string' ? error : detail?.message ?? '';
  return /session has expired|session expired|jwt expired|session_not_found|auth session missing/i.test(message)
    || detail?.code === 'PGRST301' || detail?.code === 'session_not_found' ? 'session' : 'lookup';
}
