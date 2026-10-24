'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Menu, X, ChevronDown, Beef, Milk, Heart, Stethoscope, Calculator, Bot, Wheat,
  WifiOff, BarChart3, ArrowRight, Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Logo } from '@/components/brand/logo';
import { cn } from '@/lib/utils';

const navLinks = [
  { label: 'Features', href: '#features' },
  { label: 'AI Assistant', href: '#ai' },
  { label: 'Offline', href: '#offline' },
  { label: 'Pricing', href: '#pricing' },
  { label: 'FAQ', href: '#faq' },
];

const productLinks = [
  { icon: Beef, label: 'Herd Management', desc: 'Individual animal records', href: '#demo' },
  { icon: Milk, label: 'Milk Production', desc: 'Daily yields and trends', href: '#demo' },
  { icon: Heart, label: 'Breeding & Pregnancy', desc: 'Calving and conception', href: '#demo' },
  { icon: Stethoscope, label: 'Animal Health', desc: 'Treatments and withdrawals', href: '#demo' },
  { icon: Wheat, label: 'Feed & Inventory', desc: 'Rations and stock levels', href: '#demo' },
  { icon: Calculator, label: 'Farm Profitability', desc: 'Cost per litre, margins', href: '#demo' },
  { icon: Bot, label: 'AI Assistant', desc: 'Ask your farm anything', href: '#demo' },
  { icon: BarChart3, label: 'Analytics & Reports', desc: 'Exportable insights', href: '#demo' },
];

export function Navbar() {
  const [scrolled, setScrolled] = useState(false);
  const [progress, setProgress] = useState(0);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [productsOpen, setProductsOpen] = useState(false);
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
        'fixed left-0 right-0 z-50 transition-all duration-300',
        scrolled
          ? 'bg-background/85 backdrop-blur-xl border-b border-border shadow-sm'
          : 'bg-background/60 backdrop-blur-md border-b border-transparent'
      )}
    >
      <nav className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-16 items-center justify-between gap-4">
          <Link href="/" className="group shrink-0">
            <Logo />
          </Link>

          <div className="hidden lg:flex items-center gap-1">
            <div
              className="relative"
              onMouseEnter={() => setProductsOpen(true)}
              onMouseLeave={() => setProductsOpen(false)}
            >
              <button
                className="flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium text-foreground/75 hover:text-foreground hover:bg-muted/60 transition-colors"
                aria-expanded={productsOpen}
              >
                Product
                <ChevronDown className={cn('h-4 w-4 transition-transform duration-200', productsOpen && 'rotate-180')} />
              </button>
              {productsOpen && (
                <div className="absolute top-full left-0 pt-2">
                  <div className="w-[34rem] rounded-2xl border border-border bg-card p-2.5 shadow-float animate-scale-in">
                    <div className="grid grid-cols-2 gap-1">
                      {productLinks.map((item) => (
                        <Link
                          key={item.label}
                          href={item.href}
                          className="group/item flex items-start gap-3 rounded-xl p-3 transition-colors hover:bg-muted"
                        >
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary transition-colors group-hover/item:bg-primary group-hover/item:text-primary-foreground">
                            <item.icon className="h-4 w-4" />
                          </div>
                          <span className="min-w-0">
                            <span className="block text-sm font-medium leading-tight">{item.label}</span>
                            <span className="mt-0.5 block text-xs text-muted-foreground">{item.desc}</span>
                          </span>
                        </Link>
                      ))}
                    </div>
                    <Link
                      href="#demo"
                      className="mt-1.5 flex items-center justify-between rounded-xl bg-muted/60 px-4 py-3 text-sm font-medium transition-colors hover:bg-muted"
                    >
                      <span className="flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-accent" />
                        See it all in the live demo
                      </span>
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  </div>
                </div>
              )}
            </div>
            {navLinks.map((link) => (
              <Link
                key={link.label}
                href={link.href}
                className="rounded-lg px-3 py-2 text-sm font-medium text-foreground/75 hover:text-foreground hover:bg-muted/60 transition-colors"
              >
                {link.label}
              </Link>
            ))}
          </div>

          <div className="hidden lg:flex items-center gap-2">
            <Button variant="ghost" size="sm" className="rounded-full" asChild>
              <Link href="/signin">Sign In</Link>
            </Button>
            <Button size="sm" className="group rounded-full shadow-md" asChild>
              <Link href="/signup">
                Start Free
                <ArrowRight className="ml-1.5 h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </Link>
            </Button>
          </div>

          <button
            className="lg:hidden flex h-10 w-10 items-center justify-center rounded-xl hover:bg-muted transition-colors"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label="Toggle menu"
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </nav>

      <div className="relative h-0.5 w-full overflow-hidden bg-transparent">
        <div
          className="h-full bg-gradient-to-r from-primary via-primary to-accent transition-[width] duration-150 ease-out"
          style={{ width: `${progress}%` }}
        />
      </div>

      {mobileOpen && (
        <div className="lg:hidden max-h-[calc(100dvh-4rem)] overflow-y-auto border-t border-border bg-background animate-fade-in">
          <div className="px-4 py-5">
            <button
              className="flex w-full items-center justify-between rounded-xl border border-border px-4 py-3 text-sm font-medium"
              onClick={() => setOpenGroup(openGroup === 'product' ? null : 'product')}
              aria-expanded={openGroup === 'product'}
            >
              <span>Product</span>
              <ChevronDown className={cn('h-4 w-4 transition-transform', openGroup === 'product' && 'rotate-180')} />
            </button>
            {openGroup === 'product' && (
              <div className="mt-2 grid grid-cols-2 gap-1.5 animate-fade-in">
                {productLinks.map((item) => (
                  <Link
                    key={item.label}
                    href={item.href}
                    className="flex items-center gap-2.5 rounded-lg bg-muted/50 p-2.5"
                    onClick={() => setMobileOpen(false)}
                  >
                    <item.icon className="h-4 w-4 shrink-0 text-primary" />
                    <span className="text-xs font-medium leading-tight">{item.label}</span>
                  </Link>
                ))}
              </div>
            )}

            <div className="mt-3 flex flex-col">
              {navLinks.map((link) => (
                <Link
                  key={link.label}
                  href={link.href}
                  className="rounded-lg px-4 py-3 text-sm font-medium text-foreground/80 hover:bg-muted transition-colors"
                  onClick={() => setMobileOpen(false)}
                >
                  {link.label}
                </Link>
              ))}
            </div>

            <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4">
              <Button className="w-full rounded-full" asChild>
                <Link href="/signup" onClick={() => setMobileOpen(false)}>
                  Start Free
                  <ArrowRight className="ml-1.5 h-4 w-4" />
                </Link>
              </Button>
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1 rounded-full" asChild>
                  <Link href="#demo" onClick={() => setMobileOpen(false)}>Live Demo</Link>
                </Button>
                <Button variant="outline" className="flex-1 rounded-full" asChild>
                  <Link href="/signin" onClick={() => setMobileOpen(false)}>Sign In</Link>
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
