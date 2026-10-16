'use client';

import Link from 'next/link';
import { Beef, Milk, Heart, Stethoscope, Calculator, Bot, WifiOff, BarChart3, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';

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
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16">
        <div className="grid gap-10 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <Link href="/" className="flex items-center gap-2 mb-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground font-bold text-lg shadow-md">
                <span className="font-display">Q</span>
              </div>
              <span className="font-display text-xl font-bold tracking-tight">
                Dairi<span className="text-primary">Q</span>
              </span>
            </Link>
            <p className="text-sm text-muted-foreground max-w-sm text-pretty">
              The complete dairy farm management platform with AI-powered insights.
              Track every cow, every litre and every shilling — even when you're offline.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Button size="sm" asChild>
                <Link href="#pricing">Start Free</Link>
              </Button>
              <Button size="sm" variant="outline" asChild>
                <Link href="#demo">
                  Live Demo
                  <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                </Link>
              </Button>
            </div>
          </div>

          {Object.entries(footerLinks).map(([section, links]) => (
            <div key={section}>
              <h4 className="text-sm font-semibold mb-4">{section}</h4>
              <ul className="space-y-2.5">
                {links.map((link) => (
                  <li key={link.label}>
                    <Link
                      href={link.href}
                      className="text-sm text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-12 pt-8 border-t border-border flex flex-col sm:flex-row items-center justify-between gap-4">
          <p className="text-xs text-muted-foreground">
            © 2026 DairiQ. All rights reserved. Built for dairy farmers in Africa and beyond.
          </p>
          <div className="flex items-center gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <WifiOff className="h-3.5 w-3.5 text-primary" />
              Offline-ready
            </span>
            <span>M-Pesa supported</span>
            <span>Multi-currency</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
