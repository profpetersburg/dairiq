'use client';

import { useState, useEffect } from 'react';
import { X, Sparkles, ExternalLink } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Language } from '@/lib/i18n/dictionary';
import { landingT } from '@/lib/i18n/landing/dictionary';

const STORAGE_KEY = 'dairiq-promo-dismissed';

type PromoSettings = {
  promo_enabled: boolean;
  promo_text: string;
  promo_link_url: string;
  promo_link_label: string;
  promo_start_at: string | null;
  promo_end_at: string | null;
};

export function PromoBanner({ lang }: { lang: Language }) {
  const [visible, setVisible] = useState(false);
  const [settings, setSettings] = useState<PromoSettings | null>(null);

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from('site_settings')
        .select('promo_enabled, promo_text, promo_link_url, promo_link_label, promo_start_at, promo_end_at')
        .eq('id', 1)
        .maybeSingle();

      if (data && data.promo_enabled && data.promo_text) {
        const now = new Date();
        const start = data.promo_start_at ? new Date(data.promo_start_at) : null;
        const end = data.promo_end_at ? new Date(data.promo_end_at) : null;

        const beforeStart = start && now < start;
        const afterEnd = end && now > end;

        if (!beforeStart && !afterEnd) {
          setSettings(data);
          const dismissed = sessionStorage.getItem(STORAGE_KEY);
          if (!dismissed) setVisible(true);
        }
      }
    })();
  }, []);

  const dismiss = () => {
    sessionStorage.setItem(STORAGE_KEY, '1');
    setVisible(false);
  };

  useEffect(() => {
    document.documentElement.style.setProperty('--promo-h', visible ? '2.75rem' : '0px');
    return () => {
      document.documentElement.style.setProperty('--promo-h', '0px');
    };
  }, [visible]);

  if (!visible || !settings) return null;

  return (
    <div className="fixed left-0 right-0 top-0 z-50 bg-gradient-to-r from-brand-800 via-brand-700 to-brand-600 text-primary-foreground shadow-elevate">
      <div className="mx-auto max-w-shell px-4 sm:px-6 lg:px-8">
        <div className="flex min-h-touch items-center justify-center gap-3 px-10 py-2 text-center">
          <Sparkles className="h-4 w-4 shrink-0 animate-pulse" aria-hidden="true" />
          <p className="truncate text-sm font-medium">{settings.promo_text}</p>
          {settings.promo_link_url && settings.promo_link_label && (
            <a
              href={settings.promo_link_url}
              className="hidden shrink-0 items-center gap-1 rounded-full bg-primary-foreground/20 px-3 py-1 text-xs font-medium transition-colors hover:bg-primary-foreground/30 sm:inline-flex"
            >
              {settings.promo_link_label}
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          )}
          <button
            onClick={dismiss}
            className="absolute right-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full transition-colors hover:bg-primary-foreground/20"
            aria-label={landingT(lang, 'promo.dismiss')}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
