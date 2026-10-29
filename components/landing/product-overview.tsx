import { Beef, Milk, CircleDollarSign, Bot, Check } from 'lucide-react';
import type { Language } from '@/lib/i18n/dictionary';
import { landingT } from '@/lib/i18n/landing/dictionary';

const groups = [
  {
    icon: Beef,
    tagKey: 'po.group1.tag',
    titleKey: 'po.group1.title',
    bodyKey: 'po.group1.body',
    feats: ['po.group1.feat.1', 'po.group1.feat.2', 'po.group1.feat.3', 'po.group1.feat.4'],
    image:
      'https://images.pexels.com/photos/15835798/pexels-photo-15835798.jpeg?auto=compress&cs=tinysrgb&w=1200',
    imageAlt: 'African farmers caring for cattle in a sunlit pasture',
    reverse: false,
    accent: 'bg-brand-50 text-brand-700 border-brand-200',
  },
  {
    icon: Milk,
    tagKey: 'po.group2.tag',
    titleKey: 'po.group2.title',
    bodyKey: 'po.group2.body',
    feats: ['po.group2.feat.1', 'po.group2.feat.2', 'po.group2.feat.3', 'po.group2.feat.4'],
    image:
      'https://images.pexels.com/photos/15835856/pexels-photo-15835856.jpeg?auto=compress&cs=tinysrgb&w=1200',
    imageAlt: 'African woman milking a cow by hand in a green pasture',
    reverse: true,
    accent: 'bg-leaf-50 text-leaf-700 border-leaf-200',
  },
  {
    icon: CircleDollarSign,
    tagKey: 'po.group3.tag',
    titleKey: 'po.group3.title',
    bodyKey: 'po.group3.body',
    feats: ['po.group3.feat.1', 'po.group3.feat.2', 'po.group3.feat.3', 'po.group3.feat.4'],
    image:
      'https://images.pexels.com/photos/12638149/pexels-photo-12638149.jpeg?auto=compress&cs=tinysrgb&w=1200',
    imageAlt: 'African woman in traditional clothing holding a bucket in a farm field',
    reverse: false,
    accent: 'bg-gold-50 text-gold-700 border-gold-200',
  },
  {
    icon: Bot,
    tagKey: 'po.group4.tag',
    titleKey: 'po.group4.title',
    bodyKey: 'po.group4.body',
    feats: ['po.group4.feat.1', 'po.group4.feat.2', 'po.group4.feat.3', 'po.group4.feat.4'],
    image:
      'https://images.pexels.com/photos/33567124/pexels-photo-33567124.jpeg?auto=compress&cs=tinysrgb&w=1200',
    imageAlt: 'African man in a yellow shirt standing beside a cow on a farm in Kenya',
    reverse: true,
    accent: 'bg-brand-50 text-brand-700 border-brand-200',
  },
];

export function ProductOverview({ lang }: { lang: Language }) {
  const t = (key: string) => landingT(lang, key);

  return (
    <section id="product" className="relative overflow-hidden border-y border-border bg-muted/30 py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-background/70 px-4 py-1.5 text-sm font-medium text-primary shadow-hairline">
            {t('productOverview.badge')}
          </span>
          <h2 className="mt-5 font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl">
            {t('productOverview.title')}
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-muted-foreground text-pretty">
            {t('productOverview.subtitle')}
          </p>
        </div>

        <div className="mt-16 space-y-20 lg:space-y-28">
          {groups.map((group, idx) => (
            <div
              key={group.titleKey}
              className={`grid items-center gap-10 lg:grid-cols-2 ${group.reverse ? 'lg:grid-flow-col-dense' : ''}`}
            >
              <div className={group.reverse ? 'lg:col-start-2' : ''}>
                <span className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-medium ${group.accent}`}>
                  <group.icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {t(group.tagKey)}
                </span>
                <h3 className="mt-5 font-display text-2xl font-bold leading-tight tracking-tight text-balance sm:text-3xl">
                  {t(group.titleKey)}
                </h3>
                <p className="mt-4 text-base leading-relaxed text-muted-foreground text-pretty lg:text-lg">
                  {t(group.bodyKey)}
                </p>
                <ul className="mt-6 grid gap-2.5 sm:grid-cols-2">
                  {group.feats.map((featKey) => (
                    <li key={featKey} className="flex items-start gap-2.5 text-sm">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                      <span className="text-muted-foreground">{t(featKey)}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className={`relative ${group.reverse ? 'lg:col-start-1 lg:row-start-1' : ''}`}>
                <div
                  className="pointer-events-none absolute -inset-3 rounded-[1.5rem] bg-gradient-to-br from-brand-300/20 via-transparent to-leaf-300/10 blur-xl"
                  aria-hidden="true"
                />
                <div className="relative overflow-hidden rounded-panel border border-border bg-card shadow-float">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={group.image}
                    alt={group.imageAlt}
                    className="h-72 w-full object-cover lg:h-80"
                    loading="lazy"
                    width={600}
                    height={320}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
