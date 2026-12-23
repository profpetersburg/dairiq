export type StaffSection = 'performance' | 'targets' | 'team' | 'crm' | 'referrals' | 'operations' | 'support' | 'finance' | 'earnings' | 'account';
export type AdminStaffSection = 'directory' | 'performance' | 'targets' | 'crm' | 'operations' | 'support' | 'rules' | 'settings';
export type WorkspaceSection<T extends string> = { id: T; label: string };

export function staffWorkspaceSections(role: string, hasReferrals: boolean): WorkspaceSection<StaffSection>[] {
  const sections: WorkspaceSection<StaffSection>[] = [];
  if (role === 'sales_manager' || role === 'regional_manager') sections.push({ id: 'team', label: role === 'regional_manager' ? 'Region' : 'Team' });
  if (role === 'operations') sections.push({ id: 'operations', label: 'Operations' });
  if (role === 'support') sections.push({ id: 'support', label: 'Support' });
  if (role === 'finance') sections.push({ id: 'finance', label: 'Finance reviews' });
  sections.push({ id: 'performance', label: 'My performance' }, { id: 'targets', label: 'My targets' });
  if (['sales_agent', 'sales_manager', 'regional_manager'].includes(role)) sections.push({ id: 'crm', label: 'CRM' });
  if (hasReferrals) sections.push({ id: 'referrals', label: 'Referrals' });
  sections.push({ id: 'earnings', label: 'My commissions' }, { id: 'account', label: 'Account' });
  return sections;
}

export const adminStaffSections: WorkspaceSection<AdminStaffSection>[] = [
  { id: 'directory', label: 'Staff directory' },
  { id: 'performance', label: 'Sales performance' },
  { id: 'targets', label: 'Sales targets' },
  { id: 'crm', label: 'CRM' },
  { id: 'operations', label: 'Operations' },
  { id: 'support', label: 'Support' },
  { id: 'rules', label: 'Commission rules' },
  { id: 'settings', label: 'Session settings' },
];
