import Link from 'next/link';
import {
  ShoppingBasket, Store, Bike, Check, ArrowRight,
  Package, CreditCard, MapPin, Camera,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Language } from '@/lib/i18n/dictionary';
import { landingT } from '@/lib/i18n/landing/dictionary';

const roleCards = [
  {
    icon: ShoppingBasket,
    tagKey: 'marketplace.buyer.tag',
    titleKey: 'marketplace.buyer.title',
    bodyKey: 'marketplace.buyer.body',
    feats: ['marketplace.buyer.f1', 'marketplace.buyer.f2', 'marketplace.buyer.f3', 'marketplace.buyer.f4'],
    accent: 'bg-brand-50 text-brand-700 border-brand-200',
    image: 'https://images.pexels.com/photos/27651195/pexels-photo-27651195.jpeg?auto=compress&cs=tinysrgb&w=1200',
    imageAlt: 'A bustling African market scene with local vendors and vibrant produce',
  },
  {
    icon: Store,
    tagKey: 'marketplace.supplier.tag',
    titleKey: 'marketplace.supplier.title',
    bodyKey: 'marketplace.supplier.body',
    feats: ['marketplace.supplier.f1', 'marketplace.supplier.f2', 'marketplace.supplier.f3', 'marketplace.supplier.f4'],
    accent: 'bg-leaf-50 text-leaf-700 border-leaf-200',
    image: 'https://images.pexels.com/photos/34705723/pexels-photo-34705723.jpeg?auto=compress&cs=tinysrgb&w=1200',
    imageAlt: 'A joyful African female farmer holding produce in a field',
  },
  {
    icon: Bike,
    tagKey: 'marketplace.driver.tag',
    titleKey: 'marketplace.driver.title',
    bodyKey: 'marketplace.driver.body',
    feats: ['marketplace.driver.f1', 'marketplace.driver.f2', 'marketplace.driver.f3', 'marketplace.driver.f4'],
    accent: 'bg-gold-50 text-gold-700 border-gold-200',
    image: 'https://images.pexels.com/photos/36547284/pexels-photo-36547284.jpeg?auto=compress&cs=tinysrgb&w=1200',
    imageAlt: 'African delivery rider on a motorcycle wearing protective gear and helmet',
  },
];

const flowSteps = [
  { icon: Package, titleKey: 'marketplace.step1.title', bodyKey: 'marketplace.step1.body' },
  { icon: CreditCard, titleKey: 'marketplace.step2.title', bodyKey: 'marketplace.step2.body' },
  { icon: MapPin, titleKey: 'marketplace.step3.title', bodyKey: 'marketplace.step3.body' },
  { icon: Camera, titleKey: 'marketplace.step4.title', bodyKey: 'marketplace.step4.body' },
];

export function MarketplaceSection({ lang }: { lang: Language }) {
  const t = (key: string) => landingT(lang, key);

  return (
    <section id="marketplace" className="relative py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto mb-14 max-w-2xl text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-primary">{t('marketplace.eyebrow')}</p>
          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl">
            {t('marketplace.title')}
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-muted-foreground text-pretty">
            {t('marketplace.subtitle')}
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
          {roleCards.map((card, i) => (
            <div
              key={card.titleKey}
              className="group animate-fade-up flex flex-col overflow-hidden rounded-panel border border-border bg-card shadow-hairline transition-[box-shadow,transform,border-color] duration-300 ease-smooth hover:-translate-y-1 hover:border-primary/25 hover:shadow-float"
              style={{ animationDelay: `${i * 0.08}s` }}
            >
              <div className="relative h-48 overflow-hidden">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={card.image}
                  alt={card.imageAlt}
                  className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  loading="lazy"
                  width={600}
                  height={192}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-card via-card/30 to-transparent" />
                <span className={`absolute left-4 top-4 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${card.accent}`}>
                  <card.icon className="h-3 w-3" aria-hidden="true" />
                  {t(card.tagKey)}
                </span>
              </div>

              <div className="flex flex-1 flex-col p-6">
                <h3 className="font-display text-lg font-bold leading-tight tracking-tight">
                  {t(card.titleKey)}
                </h3>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground text-pretty">
                  {t(card.bodyKey)}
                </p>
                <ul className="mt-5 space-y-2.5">
                  {card.feats.map((featKey) => (
                    <li key={featKey} className="flex items-start gap-2.5 text-sm">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                      <span className="text-muted-foreground">{t(featKey)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-16">
          <div className="mx-auto mb-10 max-w-2xl text-center">
            <span className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-background/70 px-4 py-1.5 text-sm font-medium text-primary shadow-hairline">
              {t('marketplace.howTag')}
            </span>
          </div>

          <div className="relative grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="pointer-events-none absolute left-0 right-0 top-7 hidden border-t border-dashed border-border lg:block" aria-hidden="true" />

            {flowSteps.map((step, i) => (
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
                <h4 className="mt-4 font-display text-sm font-semibold leading-tight tracking-tight">
                  {t(step.titleKey)}
                </h4>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  {t(step.bodyKey)}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-12 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Button size="lg" className="group w-full sm:w-auto" asChild>
            <Link href="/join">
              {t('marketplace.cta')}
              <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </Link>
          </Button>
          <p className="text-sm text-muted-foreground">{t('marketplace.ctaNote')}</p>
        </div>
      </div>
    </section>
  );
}
