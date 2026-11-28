import Link from 'next/link';
import {
  ShieldCheck, MessageSquare, Stethoscope, FileHeart, Pill, Syringe, MilkOff,
  BellRing, Activity, FileBarChart, Check, ArrowRight, UserRound, HardHat,
  ClipboardList, Search, Send, RefreshCw, Bell, Bot, MessageCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Language } from '@/lib/i18n/dictionary';
import { landingT } from '@/lib/i18n/landing/dictionary';

const capabilities = [
  { icon: ShieldCheck, titleKey: 'vetShowcase.feature.network', descKey: 'vetShowcase.feature.networkDesc' },
  { icon: MessageCircle, titleKey: 'vetShowcase.feature.chat', descKey: 'vetShowcase.feature.chatDesc' },
  { icon: Stethoscope, titleKey: 'vetShowcase.feature.consult', descKey: 'vetShowcase.feature.consultDesc' },
  { icon: FileHeart, titleKey: 'vetShowcase.feature.records', descKey: 'vetShowcase.feature.recordsDesc' },
  { icon: Pill, titleKey: 'vetShowcase.feature.treatment', descKey: 'vetShowcase.feature.treatmentDesc' },
  { icon: Syringe, titleKey: 'vetShowcase.feature.vaccination', descKey: 'vetShowcase.feature.vaccinationDesc' },
  { icon: MilkOff, titleKey: 'vetShowcase.feature.withdrawal', descKey: 'vetShowcase.feature.withdrawalDesc' },
  { icon: BellRing, titleKey: 'vetShowcase.feature.followup', descKey: 'vetShowcase.feature.followupDesc' },
  { icon: Activity, titleKey: 'vetShowcase.feature.disease', descKey: 'vetShowcase.feature.diseaseDesc' },
  { icon: FileBarChart, titleKey: 'vetShowcase.feature.reports', descKey: 'vetShowcase.feature.reportsDesc' },
];

const steps = [
  { icon: Search, titleKey: 'vetShowcase.step1.title', bodyKey: 'vetShowcase.step1.body' },
  { icon: ClipboardList, titleKey: 'vetShowcase.step2.title', bodyKey: 'vetShowcase.step2.body' },
  { icon: MessageSquare, titleKey: 'vetShowcase.step3.title', bodyKey: 'vetShowcase.step3.body' },
  { icon: Stethoscope, titleKey: 'vetShowcase.step4.title', bodyKey: 'vetShowcase.step4.body' },
  { icon: FileHeart, titleKey: 'vetShowcase.step5.title', bodyKey: 'vetShowcase.step5.body' },
  { icon: RefreshCw, titleKey: 'vetShowcase.step6.title', bodyKey: 'vetShowcase.step6.body' },
];

const benefitKeys = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7'] as const;

const vetFeatureKeys = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9', 'f10'] as const;

const workflow = [
  {
    icon: UserRound,
    labelKey: 'vetShowcase.farmer.label',
    accent: 'bg-brand-50 text-brand-700 border-brand-200',
    items: ['vetShowcase.farmer.s1', 'vetShowcase.farmer.s2', 'vetShowcase.farmer.s3'],
  },
  {
    icon: HardHat,
    labelKey: 'vetShowcase.vet.label',
    accent: 'bg-leaf-50 text-leaf-700 border-leaf-200',
    items: ['vetShowcase.vet.s1', 'vetShowcase.vet.s2', 'vetShowcase.vet.s3', 'vetShowcase.vet.s4'],
  },
  {
    icon: Bot,
    labelKey: 'vetShowcase.dairiq.label',
    accent: 'bg-gold-50 text-gold-700 border-gold-200',
    items: ['vetShowcase.dairiq.s1', 'vetShowcase.dairiq.s2', 'vetShowcase.dairiq.s3', 'vetShowcase.dairiq.s4'],
  },
];

export function VeterinaryShowcase({ lang }: { lang: Language }) {
  const t = (key: string) => landingT(lang, key);

  return (
    <>
      {/* 1. Main veterinary feature section — capabilities grid + imagery */}
      <section id="veterinary" className="relative py-20 lg:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-primary">{t('vetShowcase.eyebrow')}</p>
              <h2 className="mt-3 font-display text-3xl font-bold leading-tight tracking-tight text-balance sm:text-4xl">
                {t('vetShowcase.feature.title')}
              </h2>
              <p className="mt-4 text-lg leading-relaxed text-muted-foreground text-pretty">
                {t('vetShowcase.feature.description')}
              </p>
              <p className="mt-3 text-lg leading-relaxed text-muted-foreground text-pretty">
                {t('vetShowcase.feature.description2')}
              </p>
              <div className="relative mt-8 overflow-hidden rounded-panel border border-border shadow-float">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/landing/dairy-veterinary-showcase.webp"
                  alt="A veterinarian examining a dairy cow inside a modern farm barn"
                  className="h-64 w-full object-cover sm:h-80"
                  loading="lazy"
                  width={800}
                  height={320}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent" />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {capabilities.map((cap, i) => (
                <div
                  key={cap.titleKey}
                  className="group animate-fade-up rounded-tile border border-border bg-card p-4 shadow-hairline transition-[box-shadow,border-color,transform] duration-300 ease-smooth hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-elevate"
                  style={{ animationDelay: `${i * 0.06}s` }}
                >
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 transition-colors group-hover:bg-brand-100">
                    <cap.icon className="h-4 w-4 text-brand-700" aria-hidden="true" />
                  </div>
                  <h3 className="mt-3 font-display text-sm font-semibold leading-tight tracking-tight">{t(cap.titleKey)}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{t(cap.descKey)}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 2. Dedicated showcase — workflow steps + farmer CTA */}
      <section id="veterinary-showcase" className="relative overflow-hidden border-y border-border bg-muted/40 py-20 lg:py-28">
        <div className="absolute inset-0 bg-dot-fade opacity-40" aria-hidden="true" />
        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto mb-14 max-w-2xl text-center">
            <p className="text-sm font-semibold uppercase tracking-wide text-primary">{t('vetShowcase.eyebrow')}</p>
            <h2 className="mt-3 font-display text-3xl font-bold leading-tight tracking-tight text-balance sm:text-4xl">
              {t('vetShowcase.title')}
            </h2>
            <p className="mt-4 text-lg leading-relaxed text-muted-foreground text-pretty">
              {t('vetShowcase.subtitle')}
            </p>
            <p className="mt-2 text-lg leading-relaxed text-muted-foreground text-pretty">
              {t('vetShowcase.subtitle2')}
            </p>
          </div>

          <div className="relative grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            <div className="pointer-events-none absolute left-0 right-0 top-7 hidden border-t border-dashed border-border lg:block" aria-hidden="true" />
            {steps.map((step, i) => (
              <div
                key={step.titleKey}
                className="group animate-fade-up relative rounded-tile border border-border bg-card p-5 shadow-hairline transition-[box-shadow,border-color] duration-300 hover:border-primary/25 hover:shadow-elevate"
                style={{ animationDelay: `${i * 0.08}s` }}
              >
                <div className="relative flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <step.icon className="h-4 w-4" aria-hidden="true" />
                </div>
                <span className="absolute right-4 top-4 font-display text-2xl font-bold text-muted-foreground/20" aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <h3 className="mt-4 font-display text-sm font-semibold leading-tight tracking-tight">{t(step.titleKey)}</h3>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{t(step.bodyKey)}</p>
              </div>
            ))}
          </div>

          {/* Farmer benefits */}
          <div className="mt-16 grid items-center gap-10 lg:grid-cols-2">
            <div className="relative overflow-hidden rounded-panel border border-border shadow-float">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/landing/dairy-vet-mobile-chat.webp"
                alt="A dairy farmer using a smartphone on pasture with cows grazing behind"
                className="h-72 w-full object-cover"
                loading="lazy"
                width={800}
                height={288}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent" />
            </div>
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-primary">{t('vetShowcase.benefits.eyebrow')}</p>
              <h3 className="mt-3 font-display text-2xl font-bold leading-tight tracking-tight text-balance sm:text-3xl">
                {t('vetShowcase.benefits.title')}
              </h3>
              <ul className="mt-6 space-y-3">
                {benefitKeys.map((b) => (
                  <li key={b} className="flex items-start gap-3 text-sm">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-leaf-100">
                      <Check className="h-3 w-3 text-leaf-700" aria-hidden="true" />
                    </span>
                    <span className="text-muted-foreground">{t(`vetShowcase.benefits.${b}`)}</span>
                  </li>
                ))}
              </ul>
              <Button size="lg" className="group mt-8" asChild>
                <Link href="/join">
                  {t('vetShowcase.benefits.cta')}
                  <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Workflow visual — farmer / veterinarian / DairiQ */}
      <section id="veterinary-workflow" className="relative py-20 lg:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto mb-14 max-w-2xl text-center">
            <p className="text-sm font-semibold uppercase tracking-wide text-primary">{t('vetShowcase.workflow.eyebrow')}</p>
            <h2 className="mt-3 font-display text-3xl font-bold leading-tight tracking-tight text-balance sm:text-4xl">
              {t('vetShowcase.workflow.title')}
            </h2>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            {workflow.map((actor, i) => (
              <div
                key={actor.labelKey}
                className="group animate-fade-up relative rounded-panel border border-border bg-card p-6 shadow-hairline transition-[box-shadow,border-color] duration-300 hover:border-primary/25 hover:shadow-elevate"
                style={{ animationDelay: `${i * 0.1}s` }}
              >
                <span className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-semibold ${actor.accent}`}>
                  <actor.icon className="h-4 w-4" aria-hidden="true" />
                  {t(actor.labelKey)}
                </span>
                <ul className="mt-5 space-y-3">
                  {actor.items.map((itemKey) => (
                    <li key={itemKey} className="flex items-start gap-2.5 text-sm">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary/60" aria-hidden="true" />
                      <span className="text-muted-foreground">{t(itemKey)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. For veterinary professionals */}
      <section id="for-veterinarians" className="relative overflow-hidden py-20 lg:py-28">
        <div className="pointer-events-none absolute inset-0 bg-aurora opacity-70" aria-hidden="true" />
        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="overflow-hidden rounded-panel border border-border bg-card shadow-float">
            <div className="grid lg:grid-cols-2">
              <div className="p-8 sm:p-10 lg:p-12">
                <span className="inline-flex items-center gap-2 rounded-full border border-leaf-200 bg-leaf-50 px-3.5 py-1.5 text-sm font-medium text-leaf-700">
                  <Stethoscope className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('vetShowcase.vets.tag')}
                </span>
                <h2 className="mt-5 font-display text-3xl font-bold leading-tight tracking-tight text-balance sm:text-4xl">
                  {t('vetShowcase.vets.title')}
                </h2>
                <p className="mt-4 text-lg leading-relaxed text-muted-foreground text-pretty">
                  {t('vetShowcase.vets.subtitle')}
                </p>
                <ul className="mt-7 grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
                  {vetFeatureKeys.map((f) => (
                    <li key={f} className="flex items-start gap-2.5 text-sm">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-leaf-600" aria-hidden="true" />
                      <span className="text-muted-foreground">{t(`vetShowcase.vets.${f}`)}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <Button size="lg" className="group" asChild>
                    <Link href="/signup?intent=veterinarian">
                      {t('vetShowcase.vets.cta')}
                      <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                    </Link>
                  </Button>
                </div>
                <p className="mt-4 text-xs leading-relaxed text-muted-foreground">{t('vetShowcase.vets.note')}</p>
              </div>
              <div className="relative min-h-[320px] border-t border-border lg:border-l lg:border-t-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/landing/dairy-veterinary-showcase.webp"
                  alt="A veterinarian providing care to a dairy cow on a modern farm"
                  className="absolute inset-0 h-full w-full object-cover"
                  loading="lazy"
                  width={800}
                  height={600}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-card/80 via-card/10 to-transparent lg:bg-gradient-to-r" />
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
