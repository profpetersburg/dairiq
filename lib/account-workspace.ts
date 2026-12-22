export function isCorporateStaffEmail(email: string | null | undefined): boolean {
  return /^[^@\s]+@dairiq\.com$/i.test(email?.trim() ?? '');
}

export type AccountWorkspace = 'staff' | 'public' | 'sign_in';
export function parseAccountWorkspace(value: unknown): AccountWorkspace | null {
  return value === 'staff' || value === 'public' || value === 'sign_in' ? value : null;
}
