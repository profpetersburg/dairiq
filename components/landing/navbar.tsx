'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Menu, X, ChevronDown, Beef, Milk, Heart, Stethoscope, Calculator, Bot, Wheat,
  BarChart3, ArrowRight, Sparkles, Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Logo } from '@/components/brand/logo';
import type { Language } from '@/lib/i18n/dictionary';
import { landingT } from '@/lib/i18n/landing/dictionary';
import { LandingLanguageSwitcher } from './language-switcher';
import { cn } from '@/lib/utils';

const navLinks = [
  { key: 'nav.features', href: '#features' },
  { key: 'nav.marketplace', href: '/marketplace' },
  { key: 'nav.veterinary', href: '/veterinarians' },
  { key: 'nav.howItWorks', href: '#how-it-works' },
  { key: 'nav.pricing', href: '/pricing' },
];

const productLinks = [
  { icon: Beef, key: 'nav.product.herd', descKey: 'nav.product.herdDesc', href: '#demo' },
  { icon: Milk, key: 'nav.product.milk', descKey: 'nav.product.milkDesc', href: '#demo' },
  { icon: Heart, key: 'nav.product.breeding', descKey: 'nav.product.breedingDesc', href: '#demo' },
  { icon: Stethoscope, key: 'nav.product.health', descKey: 'nav.product.healthDesc', href: '#demo' },
  { icon: Wheat, key: 'nav.product.feed', descKey: 'nav.product.feedDesc', href: '#demo' },
  { icon: Calculator, key: 'nav.product.finance', descKey: 'nav.product.financeDesc', href: '#demo' },
  { icon: Bot, key: 'nav.product.ai', descKey: 'nav.product.aiDesc', href: '#demo' },
  { icon: BarChart3, key: 'nav.product.analytics', descKey: 'nav.product.analyticsDesc', href: '#demo' },
];

export function Navbar({ lang }: { lang: Language }) {
  const t = (key: string) => landingT(lang, key);
  const pathname = usePathname();
  const homePath = lang === 'sw' ? '/sw' : '/';
  const pageSlug = ['veterinarians', 'marketplace', 'pricing'].find((slug) => pathname.endsWith('/' + slug));
  const languagePaths = pageSlug
    ? { en: `/${pageSlug}`, sw: `/sw/${pageSlug}` }
    : { en: '/', sw: '/sw' };
  const resolveHref = (href: string) => {
    if (href === '/veterinarians') return lang === 'sw' ? '/sw/veterinarians' : '/veterinarians';
    if (href === '/marketplace') return lang === 'sw' ? '/sw/marketplace' : '/marketplace';
    if (href === '/pricing') return lang === 'sw' ? '/sw/pricing' : '/pricing';
    return href.startsWith('#') && pathname !== homePath ? `${homePath}${href}` : href;
  };
  const [scrolled, setScrolled] = useState(false);
  const [progress, setProgress] = useState(0);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [productsOpen, setProductsOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [openGroup, setOpenGroup] = useState<string | null>(null);

  const onScroll = useCallback(() => {
    const y = window.scrollY;
    setScrolled(y > 20);
    const max = document.documentElement.scrollHeight - window.innerHeight;
    setProgress(max > 0 ? Math.min(100, (y / max) * 100) : 0);
  }, []);

  useEffect(() => {
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [onScroll]);

  useEffect(() => {
    document.body.style.overflow = mobileOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileOpen]);

  return (
    <header
      style={{ top: 'var(--promo-h, 0px)' }}
      className={cn(
        'fixed left-0 right-0 z-50 transition-[background-color,box-shadow,border-color] duration-300 ease-smooth',
        scrolled
          ? 'border-b border-border bg-background/85 shadow-hairline backdrop-blur-xl'
          : 'border-b border-transparent bg-background/60 backdrop-blur-md'
      )}
    >
      <nav className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-[4.5rem] items-center justify-between gap-4">
          <Link href={homePath} className="group shrink-0">
            <Logo />
          </Link>

          <div className="hidden lg:flex items-center gap-1">
            <div
              className="relative"
              onMouseEnter={() => setProductsOpen(true)}
              onMouseLeave={() => setProductsOpen(false)}
            >
              <button
                className="flex items-center gap-1 rounded-xl px-3 py-2.5 text-[13px] font-semibold text-foreground/70 transition-colors hover:bg-muted/70 hover:text-foreground"
                aria-expanded={productsOpen}
              >
                {t('nav.product')}
                <ChevronDown
                  className={cn('h-4 w-4 transition-transform duration-200', productsOpen && 'rotate-180')}
                  aria-hidden="true"
                />
              </button>
              {productsOpen && (
                <div className="absolute top-full left-0 pt-2">
                  <div className="w-[34rem] rounded-2xl border border-border/80 bg-card p-3 shadow-float animate-scale-in">
                    <div className="grid grid-cols-2 gap-1">
                      {productLinks.map((item) => (
                        <Link
                          key={item.key}
                          href={resolveHref(item.href)}
                          className="group/item flex items-start gap-3 rounded-xl p-3.5 transition-colors hover:bg-muted/70"
                        >
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground transition-colors group-hover/item:bg-primary group-hover/item:text-primary-foreground">
                            <item.icon className="h-4 w-4" aria-hidden="true" />
                          </div>
                          <span className="min-w-0">
                            <span className="block text-sm font-medium leading-tight">{t(item.key)}</span>
                            <span className="mt-0.5 block text-xs text-muted-foreground">{t(item.descKey)}</span>
                          </span>
                        </Link>
                      ))}
                    </div>
                    <Link
                      href={resolveHref('#demo')}
                      className="mt-1.5 flex items-center justify-between rounded-tile bg-muted/60 px-4 py-3 text-sm font-medium transition-colors hover:bg-muted"
                    >
                      <span className="flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-accent" aria-hidden="true" />
                        {t('nav.seeDemo')}
                      </span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              )}
            </div>
            {navLinks.map((link) => (
              <Link
                key={link.key}
                href={resolveHref(link.href)}
                className="rounded-xl px-3 py-2.5 text-[13px] font-semibold text-foreground/70 transition-colors hover:bg-muted/70 hover:text-foreground"
              >
                {t(link.key)}
              </Link>
            ))}
            <div className="relative" onMouseEnter={() => setAboutOpen(true)} onMouseLeave={() => setAboutOpen(false)}>
              <button type="button" onClick={() => setAboutOpen(v => !v)} aria-expanded={aboutOpen} className="flex items-center gap-1 rounded-xl px-3 py-2.5 text-[13px] font-semibold text-foreground/70 transition-colors hover:bg-muted/70 hover:text-foreground">
                {t('nav.about')}<ChevronDown className={cn('h-4 w-4 transition-transform', aboutOpen && 'rotate-180')} aria-hidden="true" />
              </button>
              {aboutOpen && <div className="absolute right-0 top-full pt-2"><div className="w-52 rounded-xl border border-border bg-card p-2 shadow-float">
                {[{ label: 'Overview', href: '/about' }, { label: 'Partners', href: '/partners' }, { label: 'Careers', href: '/careers' }].map(item => <Link key={item.href} href={item.href} onClick={() => setAboutOpen(false)} className="block rounded-lg px-3 py-2.5 text-sm font-medium text-foreground/80 hover:bg-muted hover:text-foreground">{item.label}</Link>)}
              </div></div>}
            </div>
            <Link
              href="/join"
              className="ml-1 flex items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-sm font-semibold text-primary transition-all hover:border-primary/50 hover:bg-primary/15"
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              {t('nav.join')}
            </Link>
          </div>

          <div className="hidden items-center gap-2 lg:flex">
            <LandingLanguageSwitcher lang={lang} paths={languagePaths} />
            <Button variant="ghost" size="sm" asChild>
              <Link href="/signin">{t('nav.signIn')}</Link>
            </Button>
            <Button size="sm" className="group" asChild>
              <Link href="/join">
                {t('nav.startFree')}
                <ArrowRight className="ml-1.5 h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </Link>
            </Button>
          </div>

          <button
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-border/70 bg-card transition-colors hover:bg-muted lg:hidden"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label={t('nav.toggleMenu')}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </nav>

      <div className="relative h-0.5 w-full overflow-hidden bg-transparent">
        <div
          className="h-full bg-gradient-to-r from-primary via-leaf-500 to-accent transition-[width] duration-150 ease-out"
          style={{ width: `${progress}%` }}
        />
      </div>

      {mobileOpen && (
        <div className="lg:hidden max-h-[calc(100dvh-4.5rem)] overflow-y-auto border-t border-border/80 bg-background/98 shadow-elevate animate-fade-in">
          <div className="px-4 py-6">
            <button
              className="flex min-h-touch w-full items-center justify-between rounded-tile border border-border px-4 py-3 text-sm font-medium"
              onClick={() => setOpenGroup(openGroup === 'product' ? null : 'product')}
              aria-expanded={openGroup === 'product'}
            >
              <span>{t('nav.product')}</span>
              <ChevronDown
                className={cn('h-4 w-4 transition-transform', openGroup === 'product' && 'rotate-180')}
                aria-hidden="true"
              />
            </button>
            {openGroup === 'product' && (
              <div className="mt-2 grid grid-cols-2 gap-1.5 animate-fade-in">
                {productLinks.map((item) => (
                  <Link
                    key={item.key}
                    href={resolveHref(item.href)}
                    className="flex min-h-touch items-center gap-2.5 rounded-lg bg-muted/50 p-2.5"
                    onClick={() => setMobileOpen(false)}
                  >
                    <item.icon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    <span className="text-xs font-medium leading-tight">{t(item.key)}</span>
                  </Link>
                ))}
              </div>
            )}

            <div className="mt-3 flex flex-col">
              {navLinks.map((link) => (
                <Link
                  key={link.key}
                  href={resolveHref(link.href)}
                  className="flex min-h-touch items-center rounded-lg px-4 text-sm font-medium text-foreground/80 transition-colors hover:bg-muted"
                  onClick={() => setMobileOpen(false)}
                >
                  {t(link.key)}
                </Link>
              ))}
              <button type="button" className="flex min-h-touch w-full items-center justify-between rounded-lg px-4 text-left text-sm font-medium text-foreground/80 hover:bg-muted" onClick={() => setOpenGroup(openGroup === 'about' ? null : 'about')} aria-expanded={openGroup === 'about'}>
                {t('nav.about')}<ChevronDown className={cn('h-4 w-4 transition-transform', openGroup === 'about' && 'rotate-180')} />
              </button>
              {openGroup === 'about' && <div className="ml-3 border-l border-border pl-3">
                {[{ label: 'Overview', href: '/about' }, { label: 'Partners', href: '/partners' }, { label: 'Careers', href: '/careers' }].map(item => <Link key={item.href} href={item.href} onClick={() => setMobileOpen(false)} className="flex min-h-touch items-center rounded-lg px-4 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">{item.label}</Link>)}
              </div>}
              <Link
                href="/join"
                className="mt-1.5 flex min-h-touch items-center gap-2 rounded-lg border border-primary/30 bg-primary/10 px-4 text-sm font-semibold text-primary transition-colors hover:bg-primary/15"
                onClick={() => setMobileOpen(false)}
              >
                <Users className="h-4 w-4" aria-hidden="true" />
                {t('nav.join')}
              </Link>
            </div>

            <div className="mt-3 border-t border-border pt-3">
              <LandingLanguageSwitcher lang={lang} variant="full" paths={languagePaths} />
            </div>

            <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4">
              <Button className="w-full" asChild>
                <Link href="/join" onClick={() => setMobileOpen(false)}>
                  {t('nav.startFree')}
                  <ArrowRight className="ml-1.5 h-4 w-4" aria-hidden="true" />
                </Link>
              </Button>
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" asChild>
                  <Link href={resolveHref('#demo')} onClick={() => setMobileOpen(false)}>{t('nav.liveDemo')}</Link>
                </Button>
                <Button variant="outline" className="flex-1" asChild>
                  <Link href="/signin" onClick={() => setMobileOpen(false)}>{t('nav.signIn')}</Link>
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
