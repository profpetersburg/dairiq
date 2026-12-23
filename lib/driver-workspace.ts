// Navigation preference only; never use signup metadata as an authorization claim.
export function isDedicatedDriverWorkspace(input: {
  activeDriver: boolean; hasDriverProfile: boolean; driverIntent: boolean; driverPath: boolean;
  hasOtherWorkspace: boolean; isPlatformAdmin: boolean;
}): boolean {
  if (input.isPlatformAdmin) return false;
  if (input.activeDriver) return true; // Preserve the existing driver portal behavior.
  return !input.hasOtherWorkspace && (input.hasDriverProfile || input.driverIntent || input.driverPath);
}

export function driverLandingRedirect(path: string, dedicated: boolean, hash = ''): string | null {
  if (!dedicated || path === '/app/driver' || path === '/app/verify-2fa') return null;
  if (path === '/app/settings/driver-profile' || path === '/app/driver/verification' ||
      (path === '/app/settings' && hash === '#driver-profile')) return '/app/driver?view=verification';
  if (path === '/app/settings' || path.startsWith('/app/settings/')) return '/app/driver?view=account';
  return '/app/driver';
}

export const driverTourEligible = (status: string | null | undefined) => status === 'PENDING_VERIFICATION';
