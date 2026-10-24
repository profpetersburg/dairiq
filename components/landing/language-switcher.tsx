'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Globe, Check, ChevronDown } from 'lucide-react';
import type { Language } from '@/lib/i18n/dictionary';
import { LANDING_PATHS, landingT } from '@/lib/i18n/landing/dictionary';
import { cn } from '@/lib/utils';

const OPTIONS: { code: Language; key: string }[] = [
  { code: 'en', key: 'lang.english' },
  { code: 'sw', key: 'lang.swahili' },
];

export function LandingLanguageSwitcher({
  lang,
  variant = 'icon',
  paths = LANDING_PATHS,
}: {
  lang: Language;
  variant?: 'icon' | 'full';
  /** Override where each language points, so a sub-page can switch in place. */
  paths?: Record<Language, string>;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const label = landingT(lang, 'lang.label');

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`${landingT(lang, 'lang.switchTo')}: ${label}`}
        className={cn(
          'flex min-h-touch items-center gap-2 rounded-lg text-sm font-medium text-foreground/75 transition-colors hover:bg-muted/60 hover:text-foreground',
          variant === 'full' ? 'w-full px-4' : 'px-2.5'
        )}
      >
        <Globe className="h-4 w-4 shrink-0" aria-hidden="true" />
        {variant === 'full' ? (
          <>
            <span className="flex-1 text-left">{label}</span>
            <span className="text-xs text-muted-foreground">
              {landingT(lang, lang === 'sw' ? 'lang.swahili' : 'lang.english')}
            </span>
          </>
        ) : null}
        <ChevronDown className={cn('h-3.5 w-3.5 transition-transform duration-200', open && 'rotate-180')} aria-hidden="true" />
      </button>

      {/* Kept in the DOM while closed so the alternate-locale link stays in the
          static HTML; `hidden` keeps it out of the tab order and off screen. */}
      <div
        role="menu"
        hidden={!open}
        className={cn(
          'absolute z-50 min-w-[11rem] rounded-tile border border-border bg-card p-1.5 shadow-float animate-scale-in',
          variant === 'full' ? 'left-0 right-0 top-full mt-1' : 'right-0 top-full mt-2'
        )}
      >
        {OPTIONS.map((option) => {
          const active = option.code === lang;
          return (
            <Link
              key={option.code}
              href={paths[option.code]}
              hrefLang={option.code}
              role="menuitem"
              aria-current={active ? 'true' : undefined}
              onClick={() => setOpen(false)}
              className={cn(
                'flex min-h-touch items-center justify-between gap-3 rounded-lg px-3 text-sm transition-colors',
                active ? 'bg-muted font-medium' : 'hover:bg-muted/70'
              )}
            >
              <span>{landingT(lang, option.key)}</span>
              {active && <Check className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
