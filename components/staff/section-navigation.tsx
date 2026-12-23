'use client';

import { BarChart3, Target, Users, Contact, QrCode, Truck, Headphones, ClipboardCheck, Wallet, UserCircle, Settings, ShieldCheck, LayoutGrid, ChevronRight, type LucideIcon } from 'lucide-react';
import type { WorkspaceSection } from '@/lib/staff-workspace-sections';
import styles from './workspace-shell.module.css';

const icons: Record<string, LucideIcon> = {
  performance: BarChart3, targets: Target, team: Users, crm: Contact, referrals: QrCode,
  operations: Truck, support: Headphones, finance: ClipboardCheck, earnings: Wallet,
  account: UserCircle, directory: Users, rules: ShieldCheck, settings: Settings,
};

export function StaffSectionNavigation<T extends string>({ sections, active, onChange, disabled = false }: {
  sections: WorkspaceSection<T>[]; active: T; onChange: (id: T) => void; disabled?: boolean;
}) {
  return <nav aria-label="Workspace sections" className={styles.navigation}>
    {sections.map(section => {
      const Icon = icons[section.id] || LayoutGrid;
      const selected = active === section.id;
      return <button key={section.id} type="button" aria-pressed={selected} aria-controls="staff-active-workspace" disabled={disabled}
        onClick={() => onChange(section.id)}
        className={'group flex min-h-touch min-w-0 items-center gap-2 rounded-xl px-2.5 py-2.5 text-left text-sm font-medium transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50 ' +
          (selected ? 'bg-primary text-primary-foreground shadow-hairline' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>
        <Icon aria-hidden="true" className="h-[18px] w-[18px] shrink-0"/>
        <span className="min-w-0 flex-1 break-words leading-tight">{section.label}</span>
        {selected && <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 opacity-80"/>}
      </button>;
    })}
  </nav>;
}
