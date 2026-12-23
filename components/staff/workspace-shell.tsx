import type { ReactNode } from 'react';
import { LogoMark } from '@/components/brand/logo';
import { ShieldCheck } from 'lucide-react';
import styles from './workspace-shell.module.css';

export function StaffPortalBanner({ title, subtitle, label, actions, meta }: {
  title: string; subtitle: string; label: string; actions?: ReactNode; meta?: ReactNode;
}) {
  return <header className="relative isolate overflow-hidden rounded-panel bg-brand-600 px-4 py-5 text-white shadow-float sm:px-7 sm:py-7">
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-br from-brand-600 via-brand-700 to-brand-800"/>
    <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-24 -z-10 h-64 w-64 rounded-full border-[32px] border-white/5"/>
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 flex-1 basis-full space-y-3 sm:basis-0">
        <div className="flex flex-wrap items-center gap-2"><LogoMark className="h-10 w-10 bg-white/15 text-white" /><span className="font-display text-base font-bold tracking-tight">DairiQ</span><span className="rounded-full border border-white/20 px-2.5 py-1 text-xs font-medium text-white/90">{label}</span></div>
        <h1 className="break-words font-display text-2xl font-bold leading-tight tracking-tight sm:text-3xl">{title}</h1>
        <p className="max-w-xl break-words text-sm text-brand-100">{subtitle}</p>
      </div>
      {actions && <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
    {meta && <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/15 pt-3">{meta}</div>}
  </header>;
}

export function StaffAuthHeading() {
  return <header className="space-y-3">
    <div className="flex items-center gap-3"><LogoMark className="h-12 w-12 text-2xl" /><div><h1 className="font-display text-xl font-bold tracking-tight">DairiQ Staff</h1><p className="text-xs text-muted-foreground">Employee workspace</p></div></div>
    <div className="flex items-start gap-2 rounded-xl border bg-secondary p-3 text-sm text-secondary-foreground">
      <ShieldCheck aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0"/>
      <p>Staff access is by invitation from the DairiQ Super Admin only.</p>
    </div>
  </header>;
}

export function StaffWorkspaceLayout({ navigation, children, admin = false, label = 'Staff workspace' }: {
  navigation: ReactNode; children: ReactNode; admin?: boolean; label?: string;
}) {
  return <div className={styles.area}>
    <div className={styles.layout} data-admin={admin}>
      <aside className={styles.rail}>
        <p className="mb-2 px-2 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">Workspace</p>
        {navigation}
      </aside>
      <div id="staff-active-workspace" role="region" aria-label={label} className={styles.content}>{children}</div>
    </div>
  </div>;
}
