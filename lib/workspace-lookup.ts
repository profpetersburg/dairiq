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

type AdminRoleCheck = 'is_marketplace_admin' | 'is_insurance_admin';
type AdminRoleResult = { data: unknown; error: unknown };

// The existing server functions derive the caller from auth.uid(), never a
// client-supplied identity. A failed or malformed lookup is not a denied grant:
// throw so the existing workspace error gate can handle a genuine failure.
export async function loadPlatformAdminAccess(
  hasPlatformProfile: boolean,
  checkRole: (name: AdminRoleCheck) => PromiseLike<AdminRoleResult>,
): Promise<{ marketplace: boolean; insurance: boolean }> {
  if (!hasPlatformProfile) return { marketplace: false, insurance: false };

  const [marketplaceResult, insuranceResult] = await Promise.all([
    checkRole('is_marketplace_admin'),
    checkRole('is_insurance_admin'),
  ]);
  const marketplace = requireWorkspaceLookup(marketplaceResult);
  const insurance = requireWorkspaceLookup(insuranceResult);

  if (typeof marketplace !== 'boolean' || typeof insurance !== 'boolean') {
    throw new Error('Invalid workspace permission response');
  }
  return { marketplace, insurance };
}
