import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import type { Language } from '@/lib/i18n/dictionary';

export const Demo = dynamic(
  () => import('./demo').then((mod) => ({ default: mod.Demo })),
  {
    loading: () => (
      <section id="demo" className="py-20 lg:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="h-[680px] animate-pulse rounded-2xl border border-border bg-muted/40" />
        </div>
      </section>
    ),
  }
) as ComponentType<{ lang: Language }>;
