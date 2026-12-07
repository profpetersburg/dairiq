'use client';

import { useEffect, useState } from 'react';
import { Navbar } from '@/components/landing/navbar';
import { Footer } from '@/components/landing/footer';
import { PromoBanner } from '@/components/landing/promo-banner';
import { CookieBanner } from '@/components/landing/cookie-banner';
import { CookieConsentProvider } from '@/lib/cookie-consent';
import { supabase } from '@/lib/supabase';

type Partner = { id: string; name: string; logo_url: string | null };

export default function PartnersPage() {
  const [partners, setPartners] = useState<Partner[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase
      .from('site_partners')
      .select('id,name,logo_url')
      .eq('is_active', true)
      .order('display_order')
      .then(({ data }) => {
        setPartners((data || []) as Partner[]);
        setLoading(false);
      });
  }, []);

  return (
    <CookieConsentProvider>
      <Navbar lang="en" />
      <PromoBanner lang="en" />
      <main className="min-h-screen bg-background px-4 pb-20 pt-36">
        <div className="mx-auto max-w-5xl">
          <h1 className="sr-only">Our Partners</h1>
          {loading ? (
            <p className="text-center text-sm text-muted-foreground">Loading…</p>
          ) : partners.length > 0 ? (
            <div className="grid grid-cols-2 items-center gap-8 sm:grid-cols-3 md:grid-cols-4">
              {partners.filter((partner) => partner.logo_url).map((partner) => (
                <div key={partner.id} className="flex min-h-28 items-center justify-center rounded-xl border border-border/60 bg-card p-6">
                  <img
                    src={partner.logo_url!}
                    alt={partner.name}
                    className="max-h-16 w-full object-contain"
                    loading="lazy"
                  />
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </main>
      <Footer lang="en" />
      <CookieBanner />
    </CookieConsentProvider>
  );
}
