'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { usePreferences } from '@/lib/preferences-context';
import { useFarm } from '@/lib/farm-context';
import { navGroups, isNavItemVisible } from '@/lib/app-nav';

type TourStep = { key: string; targetId?: string; titleKey?: string; bodyKey?: string };
type Rect = { top: number; left: number; width: number; height: number };

export function GuidedTour() {
  const { tourOpen, completeTour, closeTour, t } = usePreferences();
  const router = useRouter();
  const pathname = usePathname();
  const {
    farm, farms, isAdmin, canAccessFinance, isPlatformAdmin, isSuperAdmin,
    isMarketplaceAdmin, isInsuranceAdmin, isOrgOwner, isSupplier, isDriver, hasDriverProfile, isDriverVerified, isVeterinarian,
  } = useFarm();
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);

  const access = useMemo(() => ({
    isAdmin, canAccessFinance, isPlatformAdmin, isSuperAdmin, isMarketplaceAdmin,
    isInsuranceAdmin, isOrgOwner, isSupplier, isDriver, hasDriverProfile, isDriverVerified,
    isFarmMember: farms.length > 0 || !!farm, isVeterinarian,
  }), [
    isAdmin, canAccessFinance, isPlatformAdmin, isSuperAdmin, isMarketplaceAdmin,
    isInsuranceAdmin, isOrgOwner, isSupplier, isDriver, hasDriverProfile, isDriverVerified, farms.length, farm, isVeterinarian,
  ]);

  // Match the app shell's account restrictions before generating tour routes.
  // Driver-only and single-workspace supplier/vet accounts must never be sent
  // to destinations that their shell will immediately redirect away from.
  const isDriverOnlyAccount = hasDriverProfile && !isPlatformAdmin && !isMarketplaceAdmin && !isSuperAdmin;
  const isSupplierOnlyAccount =
    isSupplier && !farm && farms.length === 0 && !isDriver && !isVeterinarian &&
    !isPlatformAdmin && !isMarketplaceAdmin && !isSuperAdmin;
  const isVeterinarianOnlyAccount =
    isVeterinarian && !farm && farms.length === 0 && !isSupplier && !isDriver &&
    !isPlatformAdmin && !isMarketplaceAdmin && !isSuperAdmin;

  const featureSteps = useMemo(() => {
    const seen = new Set<string>();
    return navGroups.flatMap((group) => group.items)
      .filter((item) => {
        if (seen.has(item.href)) return false;
        seen.add(item.href);

        if (isDriverOnlyAccount) {
          return item.href === '/app/driver/verification' || item.href === '/app/settings' ||
            (isDriverVerified && item.href === '/app/driver');
        }
        if (isSupplierOnlyAccount) {
          return item.href.startsWith('/app/supplier/') ||
            item.href === '/app/supplier' || item.href === '/app/settings';
        }
        if (isVeterinarianOnlyAccount) {
          return item.href === '/app/vet' ||
            item.href.startsWith('/app/vet/') || item.href === '/app/settings';
        }
        return isNavItemVisible(item, access);
      })
      .map((item) => ({
        key: item.href,
        targetId: `tour-nav-${item.href.replace('/app/', '').replaceAll('/', '-')}`,
        titleKey: item.labelKey,
        bodyKey: item.descriptionKey,
      }));
  }, [access, isDriverOnlyAccount, isDriverVerified, isSupplierOnlyAccount, isVeterinarianOnlyAccount]);

  const steps = useMemo<TourStep[]>(() => [
    { key: 'welcome' },
    ...featureSteps,
    { key: 'mobileNav' },
    { key: 'search', targetId: 'tour-search' },
    { key: 'offline', targetId: 'tour-offline' },
    { key: 'finish' },
  ], [featureSteps]);

  const step = steps[Math.min(index, steps.length - 1)];
  const isFirst = index === 0;
  const isLast = index >= steps.length - 1;

  const measure = useCallback(() => {
    if (window.matchMedia('(max-width: 639px)').matches || !step?.targetId) {
      setRect(null);
      return;
    }
    const element = document.getElementById(step.targetId);
    if (!element) {
      setRect(null);
      return;
    }
    const bounds = element.getBoundingClientRect();
    if (!bounds.width || !bounds.height) {
      setRect(null);
      return;
    }
    setRect({
      top: bounds.top,
      left: bounds.left,
      width: bounds.width,
      height: bounds.height,
    });
  }, [step?.targetId]);

  useEffect(() => {
    if (!tourOpen) return;
    measure();
    const handleViewportChange = () => measure();
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    window.visualViewport?.addEventListener('resize', handleViewportChange);
    return () => {
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
      window.visualViewport?.removeEventListener('resize', handleViewportChange);
    };
  }, [tourOpen, measure]);

  // Each feature step represents a real app destination. Move the workspace
  // underneath the tour as the user advances or goes back, without adding a
  // browser-history entry for every tour step.
  useEffect(() => {
    if (!tourOpen || !step?.key.startsWith('/app/') || pathname === step.key) return;
    router.replace(step.key, { scroll: false });
  }, [tourOpen, step?.key, pathname, router]);

  useEffect(() => {
    if (!tourOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeTour();
      if (event.key === 'ArrowRight') setIndex((current) => Math.min(current + 1, steps.length - 1));
      if (event.key === 'ArrowLeft') setIndex((current) => Math.max(current - 1, 0));
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [tourOpen, closeTour, steps.length]);

  useEffect(() => {
    if (tourOpen) setIndex(0);
  }, [tourOpen]);

  if (!tourOpen || !step) return null;

  const next = () => isLast ? completeTour() : setIndex((current) => current + 1);
  const back = () => setIndex((current) => Math.max(current - 1, 0));
  const title = step.titleKey ? t(step.titleKey) : t(`tour.${step.key}.title`);
  const body = step.bodyKey ? t(step.bodyKey) : t(`tour.${step.key}.body`);
  const progress = t('tour.stepOf', 'Step {n} of {total}')
    .replace('{n}', String(index + 1))
    .replace('{total}', String(steps.length));

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto p-4"
      style={{
        backgroundColor: rect ? 'transparent' : 'rgba(2, 12, 8, 0.16)',
        paddingTop: 'max(1rem, env(safe-area-inset-top))',
        paddingRight: 'max(1rem, env(safe-area-inset-right))',
        paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
        paddingLeft: 'max(1rem, env(safe-area-inset-left))',
      }}
      role="dialog"
      aria-modal="true"
      aria-label={t('tour.welcome.title')}
    >
      {rect && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed rounded-xl ring-2 ring-primary transition-all duration-300"
          style={{
            top: rect.top - 6,
            left: rect.left - 6,
            width: rect.width + 12,
            height: rect.height + 12,
            boxShadow: '0 0 0 9999px rgba(2, 12, 8, 0.72)',
          }}
        />
      )}

      <section
        className="relative z-[1] my-auto flex w-full max-w-[26rem] flex-col overflow-y-auto overscroll-contain rounded-2xl border border-border bg-card p-4 shadow-float animate-scale-in sm:p-5"
        style={{
          maxHeight: 'calc(var(--app-viewport-height, 100dvh) - 2rem - env(safe-area-inset-top) - env(safe-area-inset-bottom))',
        }}
      >
        <div className="mb-3 flex shrink-0 items-start justify-between gap-3">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-primary">{progress}</span>
          <button
            onClick={closeTour}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
            aria-label={t('tour.skip')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0">
          <h3 className="font-display text-lg font-semibold">{title}</h3>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
        </div>

        <div className="mt-5 h-1.5 shrink-0 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={index + 1} aria-label={progress}>
          <div className="h-full rounded-full bg-primary transition-all duration-300" style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
        </div>

        <div className="mt-4 flex shrink-0 flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
          {!isFirst && (
            <Button variant="ghost" size="sm" onClick={back} className="min-h-touch w-full rounded-full sm:w-auto">
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />{t('tour.back')}
            </Button>
          )}
          <Button size="sm" onClick={next} className="min-h-touch w-full rounded-full sm:w-auto">
            {isLast ? <><Check className="mr-1.5 h-3.5 w-3.5" />{t('tour.done')}</> : <>{t('tour.next')}<ArrowRight className="ml-1.5 h-3.5 w-3.5" /></>}
          </Button>
        </div>

        {isFirst && (
          <button onClick={completeTour} className="mt-3 min-h-touch w-full shrink-0 text-center text-xs text-muted-foreground hover:text-foreground">
            {t('tour.skip')}
          </button>
        )}
      </section>
    </div>
  );
}
