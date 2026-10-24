'use client';

import Link from 'next/link';
import { WifiOff, ArrowRight, Mail, MapPin, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Logo } from '@/components/brand/logo';

const footerLinks = {
  Product: [
    { label: 'Herd Management', href: '#features' },
    { label: 'Milk Production', href: '#features' },
    { label: 'Breeding & Pregnancy', href: '#features' },
    { label: 'Animal Health', href: '#features' },
    { label: 'Feed & Inventory', href: '#features' },
    { label: 'Farm Profitability', href: '#features' },
  ],
  Platform: [
    { label: 'AI Assistant', href: '#ai' },
    { label: 'Offline Mode', href: '#offline' },
    { label: 'Analytics & Reports', href: '#features' },
    { label: 'Live Demo', href: '#demo' },
    { label: 'Pricing', href: '#pricing' },
  ],
  Company: [
    { label: 'About Us', href: '/about' },
    { label: 'Contact', href: '/contact' },
    { label: 'Help Centre', href: '/help' },
    { label: 'Privacy Policy', href: '/privacy' },
    { label: 'Terms of Service', href: '/terms' },
  ],
};

export function Footer() {
  return (
    <footer className="border-t border-border bg-muted/30">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <Link href="/" className="group inline-flex">
              <Logo />
            </Link>
            <p className="mt-4 max-w-sm text-sm text-muted-foreground text-pretty">
              The complete dairy farm management platform with AI-powered insights. Track every cow, every
              litre and every shilling — even when you&apos;re offline.
            </p>

            <div className="mt-6 flex flex-wrap gap-3">
              <Button size="sm" className="group rounded-full" asChild>
                <Link href="/signup">
                  Start free
                  <ArrowRight className="ml-1.5 h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </Link>
              </Button>
              <Button size="sm" variant="outline" className="rounded-full" asChild>
                <Link href="#demo">Live demo</Link>
              </Button>
            </div>

            <div className="mt-6 space-y-2 text-sm text-muted-foreground">
              <p className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-primary" />
                hello@dairiq.com
              </p>
              <p className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-primary" />
                Nairobi, Kenya
              </p>
            </div>
          </div>

          {Object.entries(footerLinks).map(([section, links]) => (
            <div key={section} className="lg:col-span-2">
              <h4 className="mb-4 text-sm font-semibold">{section}</h4>
              <ul className="space-y-2.5">
                {links.map((link) => (
                  <li key={link.label}>
                    <Link
                      href={link.href}
                      className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-12 flex flex-col items-center justify-between gap-4 border-t border-border pt-8 sm:flex-row">
          <p className="text-xs text-muted-foreground">
            © 2026 DairiQ. All rights reserved. Built for dairy farmers in Africa and beyond.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <WifiOff className="h-3.5 w-3.5 text-primary" />
              Offline-ready
            </span>
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-primary" />
              Your data is private
            </span>
            <span>M-Pesa supported</span>
            <span>Multi-currency</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
