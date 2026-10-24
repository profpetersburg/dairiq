'use client';

import Link from 'next/link';
import { ChevronRight, Home } from 'lucide-react';
import { navItemForPath } from '@/lib/app-nav';
import { usePreferences } from '@/lib/preferences-context';

export function Breadcrumbs({ pathname }: { pathname: string }) {
  const { t } = usePreferences();
  const item = navItemForPath(pathname);
  const label = item
    ? t(item.labelKey)
    : pathname.split('/').filter(Boolean).slice(-1)[0] ?? t('shell.breadcrumbDashboard');

  return (
    <nav aria-label="Breadcrumb" className="hidden items-center gap-1.5 text-sm sm:flex">
      <Link
        href="/app/dashboard"
        className="flex items-center gap-1.5 text-muted-foreground transition-colors hover:text-foreground"
      >
        <Home className="h-3.5 w-3.5" />
        <span className="sr-only">{t('shell.breadcrumbDashboard')}</span>
      </Link>
      <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/50" />
      <span className="font-medium text-foreground">{label}</span>
    </nav>
  );
}
