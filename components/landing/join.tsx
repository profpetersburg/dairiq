'use client';

import Link from 'next/link';
import {
  ArrowLeft, ArrowRight, Beef, Store, Bike, Stethoscope, Check, ShieldCheck, LogIn,
  MessageCircle, LifeBuoy, Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import type { Language } from '@/lib/i18n/dictionary';
import { landingT } from '@/lib/i18n/landing/dictionary';
import { LandingLanguageSwitcher } from './language-switcher';
import { cn } from '@/lib/utils';

type Role = {
  key: 'farm' | 'supplier' | 'driver' | 'veterinarian';
  icon: typeof Beef;
  href: string;
  needs: string[];
  tone: string;
  featured?: boolean;
};

const ROLES: Role[] = [
  {
    key: 'farm',
    icon: Beef,
    href: '/signup',
    needs: ['join.farm.need1', 'join.farm.need2', 'join.farm.need3'],
    tone: 'border-brand-200 bg-brand-50/60',
    featured: true,
  },
  {
    key: 'supplier',
    icon: Store,
    href: '/signup?intent=supplier',
    needs: [
      'join.supplier.need1',
      'join.supplier.need2',
      'join.supplier.need3',
      'join.supplier.need4',
    ],
    tone: 'border-border',
  },
  {
    key: 'driver',
    icon: Bike,
    href: '/signup?intent=driver',
    needs: [
      'join.driver.need1',
      'join.driver.need2',
      'join.driver.need3',
      'join.driver.need4',
    ],
    tone: 'border-border',
  },
  {
    key: 'veterinarian',
    icon: Stethoscope,
    href: '/signup?intent=veterinarian',
    needs: [
      'join.veterinarian.need1',
      'join.veterinarian.need2',
      'join.veterinarian.need3',
      'join.veterinarian.need4',
    ],
    tone: 'border-border',
  },
];

const STEPS = ['join.step1', 'join.step2', 'join.step3'];

const JOIN_PATHS: Record<Language, string> = { en: '/join', sw: '/sw/join' };

export function JoinSections({ lang }: { lang: Language }) {
  const t = (key: string, params?: Record<string, string | number>) =>
    landingT(lang, key, params);

  const homeHref = lang === 'sw' ? '/sw' : '/';

  return (
    <div className="min-h-screen bg-gradient-to-b from-background to-muted/20">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8 lg:py-20">
        <Link
          href={homeHref}
          className="inline-flex min-h-touch items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t('join.back')}
        </Link>

        <div className="mt-6 flex justify-center">
          <LandingLanguageSwitcher lang={lang} paths={JOIN_PATHS} />
        </div>

        <div className="mt-10 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-gold-200 bg-gold-50 px-3 py-1 text-xs font-medium text-gold-700">
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            {t('join.eyebrow')}
          </span>
          <h1 className="mt-4 font-display text-3xl font-bold leading-tight tracking-tight text-balance sm:text-4xl lg:text-5xl">
            {t('join.title')}
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-lg leading-relaxed text-muted-foreground text-pretty">
            {t('join.subtitle')}
          </p>
        </div>

        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {ROLES.map((role) => {
            const Icon = role.icon;
            return (
              <Card
                key={role.key}
                variant="interactive"
                className={cn('group relative flex flex-col overflow-hidden p-6', role.tone)}
              >
                {role.featured && (
                  <Badge className="absolute right-4 top-4 text-xs">{t('join.farm.tag')}</Badge>
                )}

                <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-secondary text-secondary-foreground transition-colors duration-300 ease-smooth group-hover:bg-primary group-hover:text-primary-foreground">
                  <Icon className="h-6 w-6" aria-hidden="true" />
                </div>

                <h2 className="mt-5 font-display text-xl font-bold leading-tight tracking-tight">
                  {t(`join.${role.key}.title`)}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {t(`join.${role.key}.body`)}
                </p>

                <p className="mt-6 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {t('join.needsTitle')}
                </p>
                <ul className="mt-3 space-y-2">
                  {role.needs.map((need) => (
                    <li key={need} className="flex items-start gap-2 text-sm">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-leaf-600" aria-hidden="true" />
                      <span className="leading-relaxed text-muted-foreground">{t(need)}</span>
                    </li>
                  ))}
                </ul>

                <p className="mt-5 flex items-start gap-2 rounded-lg border border-border bg-surface px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600" aria-hidden="true" />
                  {t(`join.${role.key}.note`)}
                </p>

                <div className="mt-6 pt-1">
                  <Button asChild className="w-full">
                    <Link href={role.href}>
                      {t(`join.${role.key}.cta`)}
                      <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                    </Link>
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>

        <div className="mt-16">
          <h2 className="text-center font-display text-2xl font-bold leading-tight tracking-tight">{t('join.howTitle')}</h2>
          <div className="mt-8 grid gap-6 sm:grid-cols-3">
            {STEPS.map((step, index) => (
              <div key={step} className="relative">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary font-display text-sm font-bold text-primary-foreground" aria-hidden="true">
                  {index + 1}
                </div>
                <p className="mt-4 font-semibold">{t(`${step}.title`)}</p>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                  {t(`${step}.body`)}
                </p>
              </div>
            ))}
          </div>
        </div>

        <Card variant="inset" className="mt-16 p-6 lg:p-8">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <h2 className="font-display text-xl font-bold leading-tight tracking-tight">{t('join.notSureTitle')}</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {t('join.notSureBody')}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-3">
              <Button asChild variant="outline">
                <Link href="/contact">
                  <MessageCircle className="mr-2 h-4 w-4" aria-hidden="true" />
                  {t('join.contactCta')}
                </Link>
              </Button>
              <Button asChild variant="ghost">
                <Link href="/help">
                  <LifeBuoy className="mr-2 h-4 w-4" aria-hidden="true" />
                  {t('join.helpCta')}
                </Link>
              </Button>
            </div>
          </div>
        </Card>

        <p className="mt-10 text-center text-sm text-muted-foreground">
          <Link
            href="/signin"
            className="inline-flex min-h-touch items-center gap-1.5 font-medium text-brand-700 underline-offset-4 hover:underline"
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            {t('join.signin')}
          </Link>
        </p>
      </div>
    </div>
  );
}
