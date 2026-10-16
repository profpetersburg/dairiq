'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { Menu, X, ChevronDown, Beef, Milk, Heart, Stethoscope, Calculator, Bot, Wheat, WifiOff, BarChart3, CalendarDays, Bell, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const navLinks = [
  { label: 'Features', href: '#features' },
  { label: 'AI Assistant', href: '#ai' },
  { label: 'Offline', href: '#offline' },
  { label: 'Pricing', href: '#pricing' },
  { label: 'FAQ', href: '#faq' },
];

const productLinks = [
  { icon: Beef, label: 'Herd Management', href: '#demo' },
  { icon: Milk, label: 'Milk Production', href: '#demo' },
  { icon: Heart, label: 'Breeding & Pregnancy', href: '#demo' },
  { icon: Stethoscope, label: 'Animal Health', href: '#demo' },
  { icon: Wheat, label: 'Feed & Inventory', href: '#demo' },
  { icon: Calculator, label: 'Farm Profitability', href: '#demo' },
  { icon: Bot, label: 'AI Assistant', href: '#demo' },
  { icon: BarChart3, label: 'Analytics & Reports', href: '#demo' },
];

export function Navbar() {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [productsOpen, setProductsOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener('scroll', onScroll);
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header
      className={cn(
        'fixed top-0 left-0 right-0 z-50 transition-all duration-300',
        scrolled
          ? 'bg-background/80 backdrop-blur-lg border-b border-border shadow-sm'
          : 'bg-background/60 backdrop-blur-md border-b border-border/50'
      )}
    >
      <nav className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-16 items-center justify-between">
          <Link href="/" className="flex items-center gap-2 group">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground font-bold text-lg shadow-md transition-transform group-hover:scale-105">
              <span className="font-display">Q</span>
            </div>
            <span className="font-display text-xl font-bold tracking-tight">
              Dairi<span className="text-primary">Q</span>
            </span>
          </Link>

          <div className="hidden lg:flex items-center gap-1">
            <div
              className="relative"
              onMouseEnter={() => setProductsOpen(true)}
              onMouseLeave={() => setProductsOpen(false)}
            >
              <button className="flex items-center gap-1 px-4 py-2 text-sm font-medium text-foreground/80 hover:text-foreground transition-colors">
                Product
                <ChevronDown className={cn('h-4 w-4 transition-transform', productsOpen && 'rotate-180')} />
              </button>
              {productsOpen && (
                <div className="absolute top-full left-0 pt-2">
                  <div className="w-80 rounded-2xl border border-border bg-card p-2 shadow-xl animate-scale-in">
                    <div className="grid grid-cols-2 gap-1">
                      {productLinks.map((item) => (
                        <Link
                          key={item.label}
                          href={item.href}
                          className="flex items-start gap-3 rounded-lg p-3 hover:bg-muted transition-colors"
                        >
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                            <item.icon className="h-4 w-4" />
                          </div>
                          <span className="text-sm font-medium">{item.label}</span>
                        </Link>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
            {navLinks.map((link) => (
              <Link
                key={link.label}
                href={link.href}
                className="px-4 py-2 text-sm font-medium text-foreground/80 hover:text-foreground transition-colors"
              >
                {link.label}
              </Link>
            ))}
          </div>

          <div className="hidden lg:flex items-center gap-3">
            <Button variant="ghost" size="sm" asChild>
              <Link href="#demo">Live Demo</Link>
            </Button>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/signin">Sign In</Link>
            </Button>
            <Button size="sm" className="shadow-md" asChild>
              <Link href="/signup">Start Free</Link>
            </Button>
          </div>

          <button
            className="lg:hidden p-2"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label="Toggle menu"
          >
            {mobileOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>

        {mobileOpen && (
          <div className="lg:hidden border-t border-border py-4 animate-fade-in">
            <div className="flex flex-col gap-1">
              {navLinks.map((link) => (
                <Link
                  key={link.label}
                  href={link.href}
                  className="px-4 py-3 text-sm font-medium text-foreground/80 hover:text-foreground hover:bg-muted rounded-lg transition-colors"
                  onClick={() => setMobileOpen(false)}
                >
                  {link.label}
                </Link>
              ))}
              <div className="flex gap-2 px-4 pt-3">
                <Button variant="outline" size="sm" className="flex-1" asChild>
                  <Link href="#demo" onClick={() => setMobileOpen(false)}>Live Demo</Link>
                </Button>
                <Button variant="outline" size="sm" className="flex-1" asChild>
                  <Link href="/signin" onClick={() => setMobileOpen(false)}>Sign In</Link>
                </Button>
                <Button size="sm" className="flex-1" asChild>
                  <Link href="/signup" onClick={() => setMobileOpen(false)}>Start Free</Link>
                </Button>
              </div>
            </div>
          </div>
        )}
      </nav>
    </header>
  );
}
