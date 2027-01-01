'use client';

import { ArrowRight, CheckCircle2, CreditCard, ShieldCheck, Smartphone } from 'lucide-react';

type Method = 'mpesa' | 'card'; // card is the existing Paystack-hosted route

type Props = {
  method: Method;
  onMethodChange: (method: Method) => void;
  mpesaEnabled: boolean;
  paystackEnabled: boolean;
  providersLoading: boolean;
  locked: boolean;
  checkoutUrl?: string | null;
  phone: string;
  onPhoneChange: (phone: string) => void;
  phoneId: string;
  planName: string;
  currency: string;
  amount: number;
  billingCycle: 'monthly' | 'annual';
  t: (key: string) => string;
};

export function SubscriptionPaymentOptions({
  method, onMethodChange, mpesaEnabled, paystackEnabled, providersLoading, locked, checkoutUrl,
  phone, onPhoneChange, phoneId, planName, currency, amount, billingCycle, t,
}: Props) {
  const options = [
    ...(paystackEnabled ? [{
      value: 'card' as const, icon: CreditCard,
      label: t('settings.sub.card'), detail: t('settings.sub.paystackDetail'),
    }] : []),
    ...(mpesaEnabled ? [{
      value: 'mpesa' as const, icon: Smartphone,
      label: t(paystackEnabled ? 'settings.sub.mpesaDirect' : 'settings.sub.mpesa'),
      detail: t('settings.sub.mpesaDetail'),
    }] : []),
  ];

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h3 className="text-sm font-semibold">{t('settings.sub.paymentMethod')}</h3>
          <p className="text-xs text-muted-foreground">{t('settings.sub.choosePaymentMethod')}</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          {t('settings.sub.securePayment')}
        </span>
      </div>
      {options.length === 0 ? (
        <p role="status" className="rounded-xl bg-muted/50 p-3 text-sm text-muted-foreground">
          {t(providersLoading ? 'settings.sub.methodsLoading' : 'settings.sub.methodsUnavailable')}
        </p>
      ) : (
        <div role="group" aria-label={t('settings.sub.paymentMethod')} className={`grid gap-2.5 ${options.length > 1 ? 'sm:grid-cols-2' : 'grid-cols-1'}`}>
          {options.map(({ value, icon: Icon, label, detail }) => {
            const selected = method === value;
            return (
              <button
                key={value} type="button" aria-pressed={selected} disabled={locked}
                onClick={() => onMethodChange(value)}
                className={`flex min-h-[5.5rem] min-w-0 items-start gap-3 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70 ${selected ? 'border-primary bg-primary/5 ring-1 ring-primary/30' : 'border-border bg-background hover:border-primary/50 hover:bg-muted/30'}`}
              >
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${selected ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'}`}>
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="block text-sm font-semibold leading-snug">{label}</span>
                  <span className="block text-xs leading-snug text-muted-foreground">{detail}</span>
                </span>
                {selected ? <CheckCircle2 className="mt-1 h-5 w-5 shrink-0 text-primary" aria-hidden="true" /> :
                  <span className="mt-1 h-5 w-5 shrink-0 rounded-full border border-border" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
      {mpesaEnabled && method === 'mpesa' && (
        <div className="space-y-1.5">
          <label htmlFor={phoneId} className="text-sm font-medium">{t('settings.sub.mpesaPhone')}</label>
          <input id={phoneId} type="tel" inputMode="tel" autoComplete="tel" disabled={locked}
            value={phone} onChange={e => onPhoneChange(e.target.value)} placeholder="0712345678"
            className="h-12 w-full rounded-xl border border-input bg-background px-3 text-base outline-none transition-shadow placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60 sm:text-sm" />
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl bg-muted/50 p-3 sm:p-4">
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">{t('settings.sub.amountDue')}</p>
          <p className="mt-1 break-words text-sm font-medium">{planName} · {t(billingCycle === 'annual' ? 'settings.sub.annual' : 'settings.sub.monthly')}</p>
        </div>
        <p className="shrink-0 font-display text-xl font-bold tabular-nums sm:text-2xl">{currency} {amount.toLocaleString()}</p>
      </div>
      {paystackEnabled && method === 'card' && checkoutUrl && (
        <div className="space-y-2 rounded-xl border border-primary/25 bg-primary/5 p-3">
          <p className="text-sm font-medium">{t('settings.sub.checkoutReady')}</p>
          <p className="text-xs text-muted-foreground">{t('settings.sub.checkoutOpenHelp')}</p>
          <a href={checkoutUrl} target="_self" rel="noreferrer" className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />{t('settings.sub.openCheckout')}<ArrowRight className="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
      )}
    </section>
  );
}
