'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Handshake } from 'lucide-react';
import { Navbar } from '@/components/landing/navbar';
import { Footer } from '@/components/landing/footer';
import { PromoBanner } from '@/components/landing/promo-banner';
import { CookieBanner } from '@/components/landing/cookie-banner';
import { CookieConsentProvider } from '@/lib/cookie-consent';
import { supabase } from '@/lib/supabase';

type Partner = { id: string; name: string; description: string; website_url: string; logo_url: string | null };
export default function PartnersPage() {
  const [partners, setPartners] = useState<Partner[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => { supabase.from('site_partners').select('id,name,description,website_url,logo_url').eq('is_active', true).order('display_order').then(({ data }) => { setPartners((data || []) as Partner[]); setLoading(false); }); }, []);
  return <CookieConsentProvider><Navbar lang="en" /><PromoBanner lang="en" /><main className="min-h-screen bg-gradient-to-b from-background to-muted/20 px-4 pb-20 pt-36"><div className="mx-auto max-w-5xl"><div className="mx-auto mb-12 max-w-2xl text-center"><div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary"><Handshake className="h-7 w-7" /></div><p className="text-sm font-semibold uppercase tracking-wider text-primary">Working together</p><h1 className="mt-3 font-display text-4xl font-bold sm:text-5xl">Our Partners</h1><p className="mt-4 text-lg leading-relaxed text-muted-foreground">We work with organisations that share our commitment to stronger, more resilient dairy farming communities.</p></div>{loading ? <p className="text-center text-sm text-muted-foreground">Loading partners…</p> : partners.length === 0 ? <p className="rounded-2xl border border-dashed border-border p-10 text-center text-muted-foreground">Partner announcements will appear here soon.</p> : <div className="grid gap-5 md:grid-cols-2">{partners.map(p => <article key={p.id} className="rounded-2xl border border-border bg-card p-7 shadow-sm"><div className="flex items-center gap-4">{p.logo_url ? <img src={p.logo_url} alt={p.name + ' logo'} className="h-14 w-14 rounded-xl object-contain" /> : <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-primary/10 font-display text-xl font-bold text-primary">{p.name.slice(0,1)}</div>}<h2 className="font-display text-xl font-semibold">{p.name}</h2></div><p className="mt-5 leading-relaxed text-muted-foreground">{p.description}</p><a href={p.website_url} target="_blank" rel="noopener noreferrer" className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline">Visit partner website <ArrowUpRight className="h-4 w-4" /></a></article>)}</div>}<p className="mt-12 text-center text-sm text-muted-foreground">Interested in partnering with DairiQ? <Link href="/contact" className="font-semibold text-primary underline">Get in touch</Link>.</p></div></main><Footer lang="en" /><CookieBanner /></CookieConsentProvider>;
}
