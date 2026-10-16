'use client';

import Link from 'next/link';
import { ArrowLeft, Heart, Target, Users, Globe, Sprout } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

export default function AboutPage() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-background to-muted/20">
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-12 lg:py-20">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors mb-8">
          <ArrowLeft className="h-4 w-4" />
          Back to home
        </Link>

        <div className="text-center mb-12">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-primary text-primary-foreground font-bold text-2xl shadow-lg mb-4">
            <span className="font-display">Q</span>
          </div>
          <h1 className="font-display text-4xl font-bold tracking-tight sm:text-5xl text-balance">
            About DairiQ
          </h1>
          <p className="mt-4 text-lg text-muted-foreground text-pretty max-w-2xl mx-auto">
            We're building the operating system for dairy farms — from the smallholder farmer with 5 cows to the commercial operation with 500.
          </p>
        </div>

        <div className="prose prose-neutral max-w-none space-y-6">
          <Card className="p-6 lg:p-8">
            <div className="flex items-center gap-3 mb-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Heart className="h-5 w-5" />
              </div>
              <h2 className="font-display text-2xl font-bold">Our Mission</h2>
            </div>
            <p className="text-muted-foreground leading-relaxed">
              Millions of dairy farmers across Africa and the developing world run their operations on paper
              notebooks and memory. When a cow gets sick, when milk production drops, when a calf is due —
              critical information is lost. DairiQ exists to change that. We believe every farmer deserves
              the same data-driven tools that the world's largest dairy operations use, designed to work
              even without reliable internet.
            </p>
          </Card>

          <Card className="p-6 lg:p-8">
            <div className="flex items-center gap-3 mb-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Target className="h-5 w-5" />
              </div>
              <h2 className="font-display text-2xl font-bold">What We Build</h2>
            </div>
            <p className="text-muted-foreground leading-relaxed">
              DairiQ is a complete dairy farm management platform. Track every animal with individual
              profiles, record daily milk production, manage breeding cycles, log health treatments,
              monitor feed inventory, and understand your farm's profitability — all in one place. Our
              AI assistant turns raw data into daily briefings and actionable insights. And because
              connectivity in rural areas is unreliable, the app works fully offline and syncs when
              you reconnect.
            </p>
          </Card>

          <div className="grid sm:grid-cols-3 gap-4">
            <Card className="p-6 text-center">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary mb-3">
                <Users className="h-5 w-5" />
              </div>
              <p className="font-display text-2xl font-bold">8,500+</p>
              <p className="text-sm text-muted-foreground mt-1">Active farmers</p>
            </Card>
            <Card className="p-6 text-center">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary mb-3">
                <Globe className="h-5 w-5" />
              </div>
              <p className="font-display text-2xl font-bold">18</p>
              <p className="text-sm text-muted-foreground mt-1">Countries served</p>
            </Card>
            <Card className="p-6 text-center">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary mb-3">
                <Sprout className="h-5 w-5" />
              </div>
              <p className="font-display text-2xl font-bold">120k+</p>
              <p className="text-sm text-muted-foreground mt-1">Animals tracked</p>
            </Card>
          </div>

          <Card className="p-6 lg:p-8">
            <h2 className="font-display text-2xl font-bold mb-4">Our Story</h2>
            <p className="text-muted-foreground leading-relaxed">
              DairiQ started with a simple observation: dairy farmers in East Africa were keeping records
              in exercise books, if at all. When a cow stopped producing, nobody remembered the last
              vaccination date. When a calf was born, the lineage was a guess. We saw that the tools
              existed for large commercial farms in Europe and North America — but they were expensive,
              required constant internet, and were built for herds of thousands, not dozens.
            </p>
            <p className="text-muted-foreground leading-relaxed mt-4">
              So we built DairiQ: affordable, offline-first, and designed for the realities of farming
              in Africa. With M-Pesa integration for payments, multi-currency support, and an interface
              that works as well on a basic smartphone as on a desktop. Today, farmers across 18 countries
              trust DairiQ to run their dairy operations.
            </p>
          </Card>

          <Card className="p-6 lg:p-8">
            <h2 className="font-display text-2xl font-bold mb-4">Our Values</h2>
            <ul className="space-y-3 text-muted-foreground">
              <li className="flex gap-3">
                <span className="font-semibold text-foreground shrink-0">Farmer-first.</span>
                Every feature starts with a real farmer's problem, not a technology looking for a use case.
              </li>
              <li className="flex gap-3">
                <span className="font-semibold text-foreground shrink-0">Offline by default.</span>
                Rural connectivity is unreliable. Our app must work with zero internet and sync when it returns.
              </li>
              <li className="flex gap-3">
                <span className="font-semibold text-foreground shrink-0">Data is for decisions.</span>
                We don't collect data for its own sake. Every record should help a farmer make a better decision.
              </li>
              <li className="flex gap-3">
                <span className="font-semibold text-foreground shrink-0">Accessible to all.</span>
                From the smallholder with 3 cows to the commercial farm with 300 — pricing and features scale with you.
              </li>
            </ul>
          </Card>
        </div>

        <div className="mt-12 text-center">
          <p className="text-muted-foreground mb-4">Ready to transform your dairy farm?</p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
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
  );
}
