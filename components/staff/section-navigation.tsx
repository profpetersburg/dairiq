'use client';

import type { WorkspaceSection } from '@/lib/staff-workspace-sections';

export function StaffSectionNavigation<T extends string>({ sections, active, onChange, disabled = false }: {
  sections: WorkspaceSection<T>[]; active: T; onChange: (id: T) => void; disabled?: boolean;
}) {
  return <nav aria-label="Workspace sections" className="flex flex-wrap gap-2 rounded-xl border bg-card p-2">
    {sections.map(section => <button key={section.id} type="button" aria-pressed={active === section.id} disabled={disabled}
      onClick={() => onChange(section.id)}
      className={'min-h-11 rounded-lg px-3 py-2 text-left text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50 ' +
        (active === section.id ? 'bg-primary text-primary-foreground' : 'bg-muted/50 text-foreground hover:bg-muted')}>
      {section.label}
    </button>)}
  </nav>;
}
