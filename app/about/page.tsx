'use client';

import Link from 'next/link';
import { Heart, Target, Coins, WifiOff, Languages } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FAQAccordion } from '@/components/landing/faq-accordion';
import { Card } from '@/components/ui/card';
import { Navbar } from '@/components/landing/navbar';
import { PromoBanner } from '@/components/landing/promo-banner';
import { Footer } from '@/components/landing/footer';
import { DocumentLang } from '@/components/landing/document-lang';
import { LandingSupportChat } from '@/components/landing/support-chat';
import { CookieBanner } from '@/components/landing/cookie-banner';
import { CookieConsentProvider } from '@/lib/cookie-consent';

export default function AboutPage() {
  return (
    <CookieConsentProvider>
      <DocumentLang lang="en" />
      <Navbar lang="en" />
      <PromoBanner lang="en" />
      <div className="min-h-screen bg-gradient-to-b from-background to-muted/20">
      <div className="mx-auto max-w-4xl px-4 pt-32 pb-12 sm:px-6 lg:px-8 lg:pb-20">

        <div className="mb-12 text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-panel bg-primary text-2xl font-bold text-primary-foreground shadow-elevate">
            <span className="font-display">Q</span>
          </div>
          <h1 className="font-display text-4xl font-bold leading-tight tracking-tight text-balance sm:text-5xl">
            About DairiQ
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-lg leading-relaxed text-muted-foreground text-pretty">
            We're building the operating system for dairy farms — from the smallholder farmer with 5 cows to the commercial operation with 500.
          </p>
        </div>

        <div className="max-w-none space-y-6">
          <Card className="p-6 lg:p-8">
            <div className="mb-4 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                <Heart className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 className="font-display text-2xl font-bold leading-tight tracking-tight">Our Mission</h2>
            </div>
            <p className="leading-relaxed text-muted-foreground">
              Millions of dairy farmers across Africa and the developing world run their operations on paper
              notebooks and memory. When a cow gets sick, when milk production drops, when a calf is due —
              critical information is lost. DairiQ exists to change that. We believe every farmer deserves
              the same data-driven tools that the world's largest dairy operations use, designed to work
              even without reliable internet.
            </p>
          </Card>

          <Card className="p-6 lg:p-8">
            <div className="mb-4 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                <Target className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 className="font-display text-2xl font-bold leading-tight tracking-tight">What We Build</h2>
            </div>
            <p className="leading-relaxed text-muted-foreground">
              DairiQ is a complete dairy farm management platform. Track every animal with individual
              profiles, record daily milk production, manage breeding cycles, log health treatments,
              monitor feed inventory, and understand your farm's profitability — all in one place. Our
              AI assistant turns raw data into daily briefings and actionable insights. And because
              connectivity in rural areas is unreliable, the app works fully offline and syncs when
              you reconnect.
            </p>
          </Card>

          <div className="grid gap-4 sm:grid-cols-3">
            <Card className="p-6 text-center">
              <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-leaf-50 text-leaf-700">
                <WifiOff className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="font-display text-lg font-semibold leading-tight">Offline first</p>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Record in the field, sync later</p>
            </Card>
            <Card className="p-6 text-center">
              <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-gold-50 text-gold-700">
                <Coins className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="font-display text-lg font-semibold leading-tight">M-Pesa ready</p>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Pay for your plan the way you already pay</p>
            </Card>
            <Card className="p-6 text-center">
              <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-info-50 text-info-700">
                <Languages className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="font-display text-lg font-semibold leading-tight">English and Kiswahili</p>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Use DairiQ in the language you work in</p>
            </Card>
          </div>

          <Card className="p-6 lg:p-8">
            <h2 className="mb-4 font-display text-2xl font-bold leading-tight tracking-tight">Our Story</h2>
            <p className="leading-relaxed text-muted-foreground">
              DairiQ started with a simple observation: dairy farmers in East Africa were keeping records
              in exercise books, if at all. When a cow stopped producing, nobody remembered the last
              vaccination date. When a calf was born, the lineage was a guess. We saw that the tools
              existed for large commercial farms in Europe and North America — but they were expensive,
              required constant internet, and were built for herds of thousands, not dozens.
            </p>
            <p className="mt-4 leading-relaxed text-muted-foreground">
              So we built DairiQ: affordable, offline-first, and designed for the realities of farming
              in Africa. With M-Pesa integration for payments, multi-currency support, and an interface
              that works as well on a basic smartphone as on a desktop.
            </p>
          </Card>

          <Card className="p-6 lg:p-8">
            <h2 className="mb-4 font-display text-2xl font-bold leading-tight tracking-tight">Our Values</h2>
            <ul className="space-y-3 leading-relaxed text-muted-foreground">
              <li className="flex gap-3">
                <span className="shrink-0 font-semibold text-foreground">Farmer-first.</span>
                Every feature starts with a real farmer's problem, not a technology looking for a use case.
              </li>
              <li className="flex gap-3">
                <span className="shrink-0 font-semibold text-foreground">Offline by default.</span>
                Rural connectivity is unreliable. Our app must work with zero internet and sync when it returns.
              </li>
              <li className="flex gap-3">
                <span className="shrink-0 font-semibold text-foreground">Data is for decisions.</span>
                We don't collect data for its own sake. Every record should help a farmer make a better decision.
              </li>
              <li className="flex gap-3">
                <span className="shrink-0 font-semibold text-foreground">Accessible to all.</span>
                From the smallholder with 3 cows to the commercial farm with 300 — pricing and features scale with you.
              </li>
            </ul>
          </Card>
        </div>

        <div className="mt-12 rounded-2xl border border-border bg-card/60 py-2">
          <section id="faq" className="px-6 py-10 lg:px-8">
            <div className="mx-auto max-w-3xl">
              <div className="mb-8 text-center">
                <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">Help and answers</p>
                <h2 className="mt-3 font-display text-3xl font-bold leading-tight tracking-tight">Frequently asked questions</h2>
              </div>
              <FAQAccordion lang="en" />
              <p className="mt-8 text-center text-sm text-muted-foreground">
                Still have questions? <Link href="/contact" className="font-medium text-brand-700 underline-offset-4 hover:underline">Talk to our team</Link>
              </p>
            </div>
          </section>
        </div>

        <div className="mt-12 text-center">
          <p className="mb-4 text-muted-foreground">Ready to transform your dairy farm?</p>
          <div className="flex flex-col justify-center gap-3 sm:flex-row">
            <Button size="lg" asChild>
              <Link href="/signup">Start Free</Link>
            </Button>
            <Button size="lg" variant="outline" asChild>
              <Link href="/contact">Contact Us</Link>
            </Button>
          </div>
        </div>
      </div>
      </div>
      <Footer lang="en" />
      <LandingSupportChat lang="en" />
      <CookieBanner />
    </CookieConsentProvider>
  );
}
