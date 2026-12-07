'use client';

import { useEffect, useState } from 'react';
import { Briefcase, MapPin, Clock3, Send, CheckCircle2 } from 'lucide-react';
import { Navbar } from '@/components/landing/navbar';
import { Footer } from '@/components/landing/footer';
import { PromoBanner } from '@/components/landing/promo-banner';
import { CookieBanner } from '@/components/landing/cookie-banner';
import { CookieConsentProvider } from '@/lib/cookie-consent';
import { supabase } from '@/lib/supabase';

type Vacancy = { id: string; title: string; slug: string; department: string; location: string; employment_type: string; summary: string; description: string; requirements: string; closing_date: string | null };
const inputClass = 'w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm';
export default function CareersPage() {
  const [vacancies, setVacancies] = useState<Vacancy[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Vacancy | null>(null);
  const [form, setForm] = useState({ full_name: '', email: '', phone: '', linkedin_url: '', cv_url: '', cover_letter: '' });
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const [emailNotice, setEmailNotice] = useState('');
  useEffect(() => { supabase.from('job_vacancies').select('*').eq('is_published', true).order('created_at', { ascending: false }).then(({ data }) => { setVacancies((data || []) as Vacancy[]); setLoading(false); }); }, []);
  const apply = async (e: React.FormEvent) => {
    e.preventDefault(); if (!selected) return; setSubmitting(true); setError(''); setEmailNotice('');
    const applicationId = crypto.randomUUID();
    const { error: insertError } = await supabase.from('job_applications').insert({ id: applicationId, vacancy_id: selected.id, vacancy_title: selected.title, ...form, linkedin_url: form.linkedin_url.trim() || null, cv_url: form.cv_url.trim() || null });
    if (insertError) setError('We could not submit your application. Please check your details and try again.');
    else {
      setSubmitted(true);
      setForm({ full_name: '', email: '', phone: '', linkedin_url: '', cv_url: '', cover_letter: '' });
      const { data: notification, error: notificationError } = await supabase.functions.invoke('careers-notifications', { body: { applicationId } });
      if (notificationError || notification?.success !== true) setEmailNotice('Your application has been received, but we could not send the confirmation email just now. The DairiQ team can still review your application.');
    }
    setSubmitting(false);
  };
  return <CookieConsentProvider><Navbar lang="en" /><PromoBanner lang="en" /><main className="min-h-screen bg-gradient-to-b from-background to-muted/20 px-4 pb-20 pt-36"><div className="mx-auto max-w-5xl"><header className="mx-auto mb-12 max-w-2xl text-center"><div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary"><Briefcase className="h-7 w-7" /></div><p className="text-sm font-semibold uppercase tracking-wider text-primary">Build with us</p><h1 className="mt-3 font-display text-4xl font-bold sm:text-5xl">Careers at DairiQ</h1><p className="mt-4 text-lg leading-relaxed text-muted-foreground">Help us build practical technology that makes dairy farming more productive and resilient.</p></header>
    {loading ? <p className="text-center text-sm text-muted-foreground">Loading opportunities…</p> : vacancies.length === 0 ? <div className="rounded-2xl border border-dashed border-border p-12 text-center"><h2 className="font-display text-xl font-semibold">No open vacancies right now</h2><p className="mt-2 text-sm text-muted-foreground">We are not currently recruiting, but please check back for future opportunities.</p></div> : <div className="grid gap-5 md:grid-cols-2">{vacancies.map(v => <article key={v.id} className="rounded-2xl border border-border bg-card p-6"><h2 className="font-display text-xl font-semibold">{v.title}</h2><div className="mt-3 flex flex-wrap gap-3 text-xs text-muted-foreground"><span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{v.location}</span><span className="inline-flex items-center gap-1"><Clock3 className="h-3.5 w-3.5" />{v.employment_type}</span>{v.department && <span>{v.department}</span>}</div><p className="mt-4 text-sm leading-relaxed text-muted-foreground">{v.summary || v.description}</p>{(v.description || v.requirements) && <details className="mt-4 rounded-lg bg-muted/40 p-3 text-sm"><summary className="cursor-pointer font-medium">View role details</summary>{v.description && <p className="mt-3 whitespace-pre-wrap leading-relaxed text-muted-foreground">{v.description}</p>}{v.requirements && <div className="mt-3"><p className="font-semibold">Requirements</p><p className="mt-1 whitespace-pre-wrap text-muted-foreground">{v.requirements}</p></div>}</details>}<button className="mt-5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground" onClick={() => { setSelected(v); setSubmitted(false); setError(''); setEmailNotice(''); }}>Apply for this role</button></article>)}</div>}
    {selected && <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-black/50 p-4" role="dialog" aria-modal="true" aria-label={'Apply for ' + selected.title}><div className="my-8 w-full max-w-2xl rounded-2xl border border-border bg-card p-6 shadow-xl"><div className="flex items-start justify-between gap-4"><div><h2 className="font-display text-2xl font-bold">Apply: {selected.title}</h2><p className="mt-1 text-sm text-muted-foreground">Complete the form below to submit your application.</p></div><button className="rounded-lg border border-border px-3 py-1.5 text-sm" onClick={() => setSelected(null)}>Close</button></div>{submitted ? <div className="py-10 text-center"><CheckCircle2 className="mx-auto h-10 w-10 text-primary" /><h3 className="mt-3 font-semibold">Application received</h3><p className="mt-1 text-sm text-muted-foreground">Thank you for your interest in joining DairiQ. A confirmation email will be sent to the address you provided.</p>{emailNotice && <p className="mx-auto mt-3 max-w-md text-sm text-amber-700">{emailNotice}</p>}</div> : <form onSubmit={apply} className="mt-6 grid gap-3 sm:grid-cols-2"><label className="space-y-1 text-sm">Full name<input className={inputClass} required maxLength={160} value={form.full_name} onChange={e => setForm({ ...form, full_name: e.target.value })} /></label><label className="space-y-1 text-sm">Email address<input className={inputClass} type="email" required value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></label><label className="space-y-1 text-sm">Phone<input className={inputClass} value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} /></label><label className="space-y-1 text-sm">LinkedIn URL<input className={inputClass} type="url" placeholder="https://" value={form.linkedin_url} onChange={e => setForm({ ...form, linkedin_url: e.target.value })} /></label><label className="space-y-1 text-sm sm:col-span-2">CV / portfolio URL<input className={inputClass} type="url" placeholder="Link to your CV or portfolio" value={form.cv_url} onChange={e => setForm({ ...form, cv_url: e.target.value })} /></label><label className="space-y-1 text-sm sm:col-span-2">Cover letter<textarea className={inputClass} rows={5} maxLength={10000} value={form.cover_letter} onChange={e => setForm({ ...form, cover_letter: e.target.value })} /></label>{error && <p className="text-sm text-destructive sm:col-span-2">{error}</p>}<div className="flex justify-end sm:col-span-2"><button className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground" disabled={submitting}>{submitting ? 'Submitting…' : <><Send className="h-4 w-4" /> Submit application</>}</button></div></form>}</div></div>}
  </div></main><Footer lang="en" /><CookieBanner /></CookieConsentProvider>;
}
