'use client';

import Link from 'next/link';
import { WifiOff, ArrowRight, Mail, MapPin, ShieldCheck, Cookie } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Logo } from '@/components/brand/logo';
import type { Language } from '@/lib/i18n/dictionary';
import { landingT } from '@/lib/i18n/landing/dictionary';
import { CookieBanner } from './cookie-banner';
import { useCookieConsent } from '@/lib/cookie-consent';

const footerSections = [
  {
    titleKey: 'footer.section.product',
    links: [
      { key: 'footer.herd', href: '/#features' },
      { key: 'footer.milk', href: '/#features' },
      { key: 'footer.breeding', href: '/#features' },
      { key: 'footer.health', href: '/#features' },
      { key: 'footer.feed', href: '/#features' },
      { key: 'footer.finance', href: '/#features' },
    ],
  },
  {
    titleKey: 'footer.section.platform',
    links: [
      { key: 'footer.ai', href: '/#ai' },
      { key: 'footer.offline', href: '/#offline' },
      { key: 'footer.analytics', href: '/#features' },
      { key: 'footer.demo', href: '/#demo' },
      { key: 'footer.marketplace', href: '/marketplace' },
      { key: 'footer.pricing', href: '/pricing' },
    ],
  },
  {
    titleKey: 'footer.section.join',
    links: [
      { key: 'footer.joinFarm', href: '/join' },
      { key: 'footer.joinSupplier', href: '/signup?intent=supplier' },
      { key: 'footer.joinDriver', href: '/signup?intent=driver' },
      { key: 'footer.joinVeterinarian', href: '/veterinarians' },
    ],
  },
  {
    titleKey: 'footer.section.company',
    links: [
      { key: 'footer.about', href: '/about' },
      { key: 'footer.faq', href: '/about#faq' },
      { key: 'footer.contact', href: '/contact' },
      { key: 'footer.help', href: '/help' },
      { key: 'footer.privacy', href: '/privacy' },
      { key: 'footer.terms', href: '/terms' },
      { key: 'footer.cookies', href: '/cookies' },
    ],
  },
];

export function Footer({ lang }: { lang: Language }) {
  const t = (key: string, params?: Record<string, string | number>) => landingT(lang, key, params);
  const { openSettings } = useCookieConsent();
  const homePath = lang === 'sw' ? '/sw' : '/';
  const resolveFooterHref = (href: string) => {
    if (href.startsWith('/#')) return `${homePath}${href.slice(1)}`;
    if (href === '#demo') return `${homePath}#demo`;
    return href;
  };

  return (
    <footer className="border-t border-neutral-800 bg-neutral-900 text-brand-200">
      <div className="mx-auto max-w-shell px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <Link href={homePath} className="group inline-flex" aria-label="DairiQ home">
              <Logo />
            </Link>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-brand-300 text-pretty">
              {t('footer.tagline')}
            </p>

            <div className="mt-6 flex flex-wrap gap-3">
              <Button size="sm" className="group" asChild>
                <Link href="/join">
                  {t('footer.startFree')}
                  <ArrowRight className="ml-1.5 h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </Link>
              </Button>
              <Button size="sm" variant="outline" asChild>
                <Link href={resolveFooterHref('#demo')}>{t('footer.liveDemo')}</Link>
              </Button>
            </div>

            <div className="mt-6 space-y-2 text-sm text-muted-foreground">
              <p className="flex items-center gap-2 text-brand-300">
                <Mail className="h-4 w-4 text-leaf-300" aria-hidden="true" />
                hello@dairiq.com
              </p>
              <p className="flex items-center gap-2 text-brand-300">
                <MapPin className="h-4 w-4 text-leaf-300" aria-hidden="true" />
                Nairobi, Kenya
              </p>
            </div>
          </div>

          {footerSections.map((section) => (
            <div key={section.titleKey} className="lg:col-span-2">
              <h4 className="mb-4 font-display text-sm font-semibold tracking-tight text-white">
                {t(section.titleKey)}
              </h4>
              <ul className="space-y-2.5">
                {section.links.map((link) => (
                  <li key={link.key}>
                    <Link
                      href={link.key === 'footer.joinVeterinarian' ? (lang === 'sw' ? '/sw/veterinarians' : '/veterinarians') : link.key === 'footer.pricing' ? (lang === 'sw' ? '/sw/pricing' : '/pricing') : link.key === 'footer.marketplace' ? (lang === 'sw' ? '/sw/marketplace' : '/marketplace') : resolveFooterHref(link.href)}
                      className="text-sm text-brand-200 transition-colors hover:text-white hover:underline"
                    >
                      {t(link.key)}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-12 flex flex-col items-center justify-between gap-4 border-t border-border pt-8 sm:flex-row">
          <p className="text-xs text-brand-300">
            {t('footer.rights', { year: new Date().getFullYear() })}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-4 text-xs text-brand-300">
            <span className="flex items-center gap-1.5">
              <WifiOff className="h-3.5 w-3.5 text-leaf-300" aria-hidden="true" />
              {t('footer.offlineReady')}
            </span>
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-leaf-300" aria-hidden="true" />
              {t('footer.private')}
            </span>
            <span>{t('footer.mpesa')}</span>
            <span>{t('footer.multiCurrency')}</span>
            <button
              onClick={openSettings}
              className="flex items-center gap-1.5 transition-colors hover:text-foreground"
            >
              <Cookie className="h-3.5 w-3.5 text-leaf-300" aria-hidden="true" />
              Cookie settings
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
