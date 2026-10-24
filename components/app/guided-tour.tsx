'use client';

import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { usePreferences } from '@/lib/preferences-context';
import { cn } from '@/lib/utils';

type TourStep = {
  key: string;
  targetId?: string;
  placement?: 'bottom' | 'top';
};

const steps: TourStep[] = [
  { key: 'welcome' },
  { key: 'dashboard', targetId: 'tour-nav-dashboard' },
  { key: 'ai', targetId: 'tour-nav-ai' },
  { key: 'herd', targetId: 'tour-nav-herd' },
  { key: 'milk', targetId: 'tour-nav-milk' },
  { key: 'finance', targetId: 'tour-nav-finance' },
  { key: 'search', targetId: 'tour-search', placement: 'bottom' },
  { key: 'offline', targetId: 'tour-offline', placement: 'bottom' },
  { key: 'finish' },
];

type Rect = { top: number; left: number; width: number; height: number };

export function GuidedTour() {
  const { tourOpen, completeTour, closeTour, t } = usePreferences();
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);

  const step = steps[index];
  const isFirst = index === 0;
  const isLast = index === steps.length - 1;

  const measure = useCallback(() => {
    if (!step?.targetId) {
      setRect(null);
      return;
    }
    const el = document.getElementById(step.targetId);
    if (!el) {
      setRect(null);
      return;
    }
    const box = el.getBoundingClientRect();
    // Hidden targets (e.g. controls only shown at wider breakpoints) have no
    // measurable box, so fall back to a centred card instead of a broken highlight.
    if (box.width === 0 || box.height === 0) {
      setRect(null);
      return;
    }
    setRect({ top: box.top, left: box.left, width: box.width, height: box.height });
  }, [step?.targetId]);

  useLayoutEffect(() => {
    if (!tourOpen) return;
    measure();
  }, [tourOpen, measure]);

  useEffect(() => {
    if (!tourOpen) return;
    const onResize = () => measure();
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onResize, true);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onResize, true);
    };
  }, [tourOpen, measure]);

  useEffect(() => {
    if (!tourOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeTour();
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(i + 1, steps.length - 1));
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(i - 1, 0));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tourOpen, closeTour]);

  useEffect(() => {
    if (tourOpen) setIndex(0);
  }, [tourOpen]);

  if (!tourOpen || !step) return null;

  const next = () => (isLast ? completeTour() : setIndex((i) => i + 1));
  const back = () => setIndex((i) => Math.max(i - 1, 0));

  const cardWidth = 360;
  const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 800;

  let cardStyle: React.CSSProperties;
  if (rect) {
    const spaceBelow = viewportHeight - (rect.top + rect.height);
    const below = spaceBelow > 220;
    const top = below ? rect.top + rect.height + 14 : Math.max(14, rect.top - 220);
    const left = Math.min(
      Math.max(14, rect.left + rect.width / 2 - cardWidth / 2),
      Math.max(14, viewportWidth - cardWidth - 14)
    );
    cardStyle = { position: 'fixed', top, left, width: cardWidth };
  } else {
    cardStyle = {
      position: 'fixed',
      top: '50%',
      left: '50%',
      width: cardWidth,
      transform: 'translate(-50%, -50%)',
    };
  }

  return (
    <div className="fixed inset-0 z-[100]" role="dialog" aria-modal="true" aria-label={t('tour.welcome.title')}>
      {rect ? (
        <div
          className="pointer-events-none absolute rounded-xl ring-2 ring-primary transition-all duration-300"
          style={{
            top: rect.top - 6,
            left: rect.left - 6,
            width: rect.width + 12,
            height: rect.height + 12,
            boxShadow: '0 0 0 9999px rgba(2, 12, 8, 0.72)',
          }}
        />
      ) : (
        <div className="absolute inset-0 bg-[rgba(2,12,8,0.72)] backdrop-blur-sm" />
      )}

      <div
        style={cardStyle}
        className="animate-fade-up rounded-2xl border border-border bg-card p-5 shadow-float"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-primary">
            {t('tour.stepOf', 'Step {n} of {total}')
              .replace('{n}', String(index + 1))
              .replace('{total}', String(steps.length))}
          </span>
          <button
            onClick={closeTour}
            className="-mr-1 -mt-1 flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-label={t('tour.skip')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <h3 className="font-display text-lg font-semibold">{t(`tour.${step.key}.title`)}</h3>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t(`tour.${step.key}.body`)}</p>

        <div className="mt-5 flex items-center gap-2">
          <div className="flex flex-1 items-center gap-1">
            {steps.map((_, i) => (
              <span
                key={i}
                className={cn(
                  'h-1.5 rounded-full transition-all duration-300',
                  i === index ? 'w-5 bg-primary' : 'w-1.5 bg-border'
                )}
              />
            ))}
          </div>

          {!isFirst && (
            <Button variant="ghost" size="sm" onClick={back} className="rounded-full">
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
              {t('tour.back')}
            </Button>
          )}

          <Button size="sm" onClick={next} className="rounded-full">
            {isLast ? (
              <>
                <Check className="mr-1.5 h-3.5 w-3.5" />
                {t('tour.done')}
              </>
            ) : (
              <>
                {t('tour.next')}
                <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
              </>
            )}
          </Button>
        </div>

        {isFirst && (
          <button
            onClick={completeTour}
            className="mt-3 w-full text-center text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            {t('tour.skip')}
          </button>
        )}
      </div>
    </div>
  );
}
