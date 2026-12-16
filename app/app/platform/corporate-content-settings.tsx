'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import { toast } from 'sonner';

type Partner = { id: string; name: string; description: string; website_url: string; logo_url: string | null; display_order: number; is_active: boolean };
type Vacancy = { id: string; title: string; slug: string; department: string; location: string; employment_type: string; summary: string; description: string; requirements: string; closing_date: string | null; is_published: boolean };
type Application = { id: string; vacancy_title: string; full_name: string; email: string; phone: string; linkedin_url: string | null; cv_url: string | null; cv_file_path: string | null; cover_letter_file_path: string | null; cover_letter: string; status: string; admin_notes: string | null; created_at: string };

const inputClass = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground';
const buttonClass = 'rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50';
const secondaryClass = 'rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted';

export default function CorporateContentSettings({ canEdit }: { canEdit: boolean }) {
  const { user } = useAuth();
  const [tab, setTab] = useState<'partners' | 'vacancies' | 'applications'>('partners');
  const [partners, setPartners] = useState<Partner[]>([]);
  const [vacancies, setVacancies] = useState<Vacancy[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [partnerDraft, setPartnerDraft] = useState<Partial<Partner> | null>(null);
  const [vacancyDraft, setVacancyDraft] = useState<Partial<Vacancy> | null>(null);
  const [careersNotificationEmails, setCareersNotificationEmails] = useState('');
  const [savingNotificationEmails, setSavingNotificationEmails] = useState(false);

  const refresh = async () => {
    setLoading(true);
    const [p, v, a, settings] = await Promise.all([
      supabase.from('site_partners').select('*').order('display_order').order('name'),
      supabase.from('job_vacancies').select('*').order('created_at', { ascending: false }),
      supabase.from('job_applications').select('*').order('created_at', { ascending: false }).limit(250),
      supabase.from('careers_notification_settings').select('recipient_emails').eq('id', 1).maybeSingle(),
    ]);
    if (p.error) toast.error('Could not load partners: ' + p.error.message);
    if (v.error) toast.error('Could not load vacancies: ' + v.error.message);
    if (a.error) toast.error('Could not load applications: ' + a.error.message);
    if (settings.error) toast.error('Could not load careers notification settings: ' + settings.error.message);
    setCareersNotificationEmails(settings.data?.recipient_emails || '');
    setPartners((p.data || []) as Partner[]);
    setVacancies((v.data || []) as Vacancy[]);
    setApplications((a.data || []) as Application[]);
    setLoading(false);
  };

  useEffect(() => { void refresh(); }, []);

  const savePartner = async () => {
    if (!partnerDraft || !canEdit || !user) return;
    setSaving(true);
    const payload = {
      name: (partnerDraft.name || '').trim(),
      description: partnerDraft.description || '',
      website_url: (partnerDraft.website_url || '').trim(),
      logo_url: partnerDraft.logo_url || null,
      display_order: Number(partnerDraft.display_order || 0),
      is_active: partnerDraft.is_active !== false,
      updated_at: new Date().toISOString(),
    };
    const result = partnerDraft.id
      ? await supabase.from('site_partners').update(payload).eq('id', partnerDraft.id)
      : await supabase.from('site_partners').insert(payload);
    if (result.error) toast.error(result.error.message);
    else { toast.success('Partner saved'); setPartnerDraft(null); await refresh(); }
    setSaving(false);
  };

  const saveVacancy = async () => {
    if (!vacancyDraft || !canEdit || !user) return;
    setSaving(true);
    const payload = {
      title: (vacancyDraft.title || '').trim(),
      slug: (vacancyDraft.slug || '').trim().toLowerCase(),
      department: vacancyDraft.department || '',
      location: vacancyDraft.location || 'Kenya / Remote',
      employment_type: vacancyDraft.employment_type || 'Full-time',
      summary: vacancyDraft.summary || '',
      description: vacancyDraft.description || '',
      requirements: vacancyDraft.requirements || '',
      closing_date: vacancyDraft.closing_date || null,
      is_published: vacancyDraft.is_published === true,
      updated_at: new Date().toISOString(),
    };
    const result = vacancyDraft.id
      ? await supabase.from('job_vacancies').update(payload).eq('id', vacancyDraft.id)
      : await supabase.from('job_vacancies').insert(payload);
    if (result.error) toast.error(result.error.message);
    else { toast.success('Vacancy saved'); setVacancyDraft(null); await refresh(); }
    setSaving(false);
  };

  const openApplicationDocument = async (path: string | null, label: string) => {
    if (!path) return;
    const documentWindow = window.open('about:blank', '_blank');
    const { data, error } = await supabase.storage.from('career-applications').createSignedUrl(path, 60);
    if (error || !data?.signedUrl) { documentWindow?.close(); toast.error(`Could not open ${label.toLowerCase()}`); return; }
    if (documentWindow) documentWindow.location.href = data.signedUrl;
    else toast.error('Your browser blocked the document window. Please allow pop-ups and try again.');
  };

  const updateApplication = async (app: Application, patch: Partial<Application>) => {
    if (!canEdit) return;
    const { error } = await supabase.from('job_applications').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', app.id);
    if (error) toast.error(error.message);
    else { toast.success('Application updated'); await refresh(); }
  };

  const saveCareersNotificationEmails = async () => {
    if (!canEdit || savingNotificationEmails) return;
    const recipients = careersNotificationEmails.split(/[;,\\n]+/).map((email) => email.trim()).filter(Boolean);
    const valid = recipients.every((email) => /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email));
    if (!valid) { toast.error('Enter valid email addresses separated by commas or new lines.'); return; }
    const normalized = Array.from(new Set(recipients.map((email) => email.toLowerCase()))).join(',');
    setSavingNotificationEmails(true);
    const { error } = await supabase.from('careers_notification_settings').upsert({ id: 1, recipient_emails: normalized, updated_at: new Date().toISOString(), updated_by: user?.id || null }, { onConflict: 'id' });
    if (error) toast.error('Could not save notification recipients: ' + error.message);
    else { setCareersNotificationEmails(normalized); toast.success('Careers notification recipients saved'); }
    setSavingNotificationEmails(false);
  };

  const removePartner = async (partner: Partner) => {
    if (!canEdit || !window.confirm('Remove ' + partner.name + ' from the partners list?')) return;
    const { error } = await supabase.from('site_partners').delete().eq('id', partner.id);
    if (error) toast.error(error.message); else { toast.success('Partner removed'); await refresh(); }
  };

  const slugify = (value: string) => value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const removeVacancy = async (vacancy: Vacancy) => {
    if (!canEdit || !window.confirm('Delete the vacancy "' + vacancy.title + '"? Existing applications will be retained.')) return;
    const { error } = await supabase.from('job_vacancies').delete().eq('id', vacancy.id);
    if (error) toast.error(error.message); else { toast.success('Vacancy deleted'); await refresh(); }
  };

  if (!canEdit) return <div className="rounded-xl border border-border p-5 text-sm text-muted-foreground">Only platform super admins can manage partners, vacancies and candidate applications.</div>;

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-lg font-semibold">Partners & Careers</h3>
        <p className="mt-1 text-sm text-muted-foreground">Manage public partner listings, open roles and candidate applications.</p>
      </div>
      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        {(['partners', 'vacancies', 'applications'] as const).map((item) => (
          <button key={item} onClick={() => setTab(item)} className={tab === item ? buttonClass : secondaryClass}>
            {item === 'partners' ? 'Partners' : item === 'vacancies' ? 'Vacancies' : `Applications (${applications.length})`}
          </button>
        ))}
      </div>

      {tab === 'partners' && <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">Partners displayed on the public Partners page.</p>
          <button className={buttonClass} onClick={() => setPartnerDraft({ name: '', description: '', website_url: 'https://', logo_url: '', display_order: 0, is_active: true })}>Add partner</button>
        </div>
        {loading ? <p className="text-sm text-muted-foreground">Loading partners…</p> : partners.map((p) => <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4">
          <div className="min-w-0"><p className="font-semibold">{p.name}</p><p className="text-sm text-muted-foreground">{p.website_url}</p><p className="mt-1 text-xs text-muted-foreground">{p.is_active ? 'Published' : 'Hidden'}</p></div>
          <div className="flex gap-2"><button className={secondaryClass} onClick={() => setPartnerDraft({ ...p })}>Edit</button><button className={secondaryClass} onClick={() => void removePartner(p)}>Remove</button></div>
        </div>)}
        {partnerDraft && <div className="grid gap-3 rounded-xl border border-primary/30 bg-muted/20 p-4 sm:grid-cols-2">
          <label className="space-y-1 text-sm">Partner name<input className={inputClass} value={partnerDraft.name || ''} onChange={e => setPartnerDraft({ ...partnerDraft, name: e.target.value })} /></label>
          <label className="space-y-1 text-sm">Website URL<input className={inputClass} type="url" value={partnerDraft.website_url || ''} onChange={e => setPartnerDraft({ ...partnerDraft, website_url: e.target.value })} /></label>
          <label className="space-y-1 text-sm sm:col-span-2">Description<textarea className={inputClass} rows={3} value={partnerDraft.description || ''} onChange={e => setPartnerDraft({ ...partnerDraft, description: e.target.value })} /></label>
          <label className="space-y-1 text-sm">Logo URL (optional)<input className={inputClass} type="url" value={partnerDraft.logo_url || ''} onChange={e => setPartnerDraft({ ...partnerDraft, logo_url: e.target.value })} /></label>
          <label className="space-y-1 text-sm">Display order<input className={inputClass} type="number" value={partnerDraft.display_order || 0} onChange={e => setPartnerDraft({ ...partnerDraft, display_order: Number(e.target.value) })} /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={partnerDraft.is_active !== false} onChange={e => setPartnerDraft({ ...partnerDraft, is_active: e.target.checked })} /> Published on website</label>
          <div className="flex justify-end gap-2 sm:col-span-2"><button className={secondaryClass} onClick={() => setPartnerDraft(null)}>Cancel</button><button className={buttonClass} disabled={saving || !partnerDraft.name?.trim() || !partnerDraft.website_url?.startsWith('https://')} onClick={() => void savePartner()}>{saving ? 'Saving…' : 'Save partner'}</button></div>
        </div>}
      </section>}

      {tab === 'vacancies' && <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-muted-foreground">Create roles and publish them to the Careers page.</p><button className={buttonClass} onClick={() => setVacancyDraft({ title: '', slug: '', department: '', location: 'Kenya / Remote', employment_type: 'Full-time', summary: '', description: '', requirements: '', is_published: false })}>Add vacancy</button></div>
        {loading ? <p className="text-sm text-muted-foreground">Loading vacancies…</p> : vacancies.map(v => <div key={v.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4"><div><p className="font-semibold">{v.title}</p><p className="text-sm text-muted-foreground">{v.department} · {v.location} · {v.employment_type}</p><p className="mt-1 text-xs text-muted-foreground">{v.is_published ? 'Published' : 'Draft'}</p></div><div className="flex gap-2"><button className={secondaryClass} onClick={() => setVacancyDraft({ ...v })}>Edit</button><button className={secondaryClass} onClick={() => void removeVacancy(v)}>Delete</button></div></div>)}
        {vacancyDraft && <div className="grid gap-3 rounded-xl border border-primary/30 bg-muted/20 p-4 sm:grid-cols-2">
          <label className="space-y-1 text-sm">Job title<input className={inputClass} value={vacancyDraft.title || ''} onChange={e => setVacancyDraft({ ...vacancyDraft, title: e.target.value, slug: vacancyDraft.id ? vacancyDraft.slug : slugify(e.target.value) })} /></label>
          <label className="space-y-1 text-sm">URL slug<input className={inputClass} value={vacancyDraft.slug || ''} onChange={e => setVacancyDraft({ ...vacancyDraft, slug: slugify(e.target.value) })} /></label>
          <label className="space-y-1 text-sm">Department<input className={inputClass} value={vacancyDraft.department || ''} onChange={e => setVacancyDraft({ ...vacancyDraft, department: e.target.value })} /></label>
          <label className="space-y-1 text-sm">Location<input className={inputClass} value={vacancyDraft.location || ''} onChange={e => setVacancyDraft({ ...vacancyDraft, location: e.target.value })} /></label>
          <label className="space-y-1 text-sm">Employment type<input className={inputClass} value={vacancyDraft.employment_type || ''} onChange={e => setVacancyDraft({ ...vacancyDraft, employment_type: e.target.value })} /></label>
          <label className="space-y-1 text-sm">Closing date<input className={inputClass} type="date" value={vacancyDraft.closing_date || ''} onChange={e => setVacancyDraft({ ...vacancyDraft, closing_date: e.target.value || null })} /></label>
          <label className="space-y-1 text-sm sm:col-span-2">Short summary<textarea className={inputClass} rows={2} value={vacancyDraft.summary || ''} onChange={e => setVacancyDraft({ ...vacancyDraft, summary: e.target.value })} /></label>
          <label className="space-y-1 text-sm sm:col-span-2">Role description<textarea className={inputClass} rows={5} value={vacancyDraft.description || ''} onChange={e => setVacancyDraft({ ...vacancyDraft, description: e.target.value })} /></label>
          <label className="space-y-1 text-sm sm:col-span-2">Requirements<textarea className={inputClass} rows={4} value={vacancyDraft.requirements || ''} onChange={e => setVacancyDraft({ ...vacancyDraft, requirements: e.target.value })} /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={vacancyDraft.is_published === true} onChange={e => setVacancyDraft({ ...vacancyDraft, is_published: e.target.checked })} /> Publish vacancy</label>
          <div className="flex justify-end gap-2 sm:col-span-2"><button className={secondaryClass} onClick={() => setVacancyDraft(null)}>Cancel</button><button className={buttonClass} disabled={saving || !vacancyDraft.title?.trim() || !vacancyDraft.slug?.trim()} onClick={() => void saveVacancy()}>{saving ? 'Saving…' : 'Save vacancy'}</button></div>
        </div>}
      </section>}

      {tab === 'applications' && <section className="space-y-3">
        <div className="rounded-xl border border-border bg-muted/20 p-4">
          <h4 className="font-semibold">New application email notifications</h4>
          <p className="mt-1 text-sm text-muted-foreground">Notify these administrators whenever a candidate submits an application. Enter one or more addresses separated by commas or new lines. If left blank, notifications go to the general contact email.</p>
          <textarea className={inputClass + ' mt-3'} rows={2} value={careersNotificationEmails} onChange={(e) => setCareersNotificationEmails(e.target.value)} placeholder="admin@dairiq.app, recruitment@dairiq.app" />
          <div className="mt-3 flex justify-end"><button type="button" className={buttonClass} disabled={savingNotificationEmails} onClick={() => void saveCareersNotificationEmails()}>{savingNotificationEmails ? 'Saving…' : 'Save notification emails'}</button></div>
        </div>
        <p className="text-sm text-muted-foreground">Candidate information is private and visible only to platform super admins.</p>
        {loading ? <p className="text-sm text-muted-foreground">Loading applications…</p> : applications.length === 0 ? <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">No applications received yet.</div> : applications.map(a => <article key={a.id} className="space-y-3 rounded-xl border border-border p-4">
          <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-semibold">{a.full_name}</p><p className="text-sm text-muted-foreground">{a.email}{a.phone ? ' · ' + a.phone : ''}</p><p className="mt-1 text-xs text-muted-foreground">Applied for {a.vacancy_title} · {new Date(a.created_at).toLocaleDateString()}</p></div><select className={inputClass + ' max-w-48'} value={a.status} onChange={e => void updateApplication(a, { status: e.target.value })}><option value="NEW">New</option><option value="REVIEWING">Reviewing</option><option value="SHORTLISTED">Shortlisted</option><option value="REJECTED">Rejected</option><option value="ACCEPTED">Accepted</option></select></div>
          {(a.cv_file_path || a.cover_letter_file_path || a.cv_url || a.cover_letter) && <div className="flex flex-wrap gap-3 text-sm">{a.cv_file_path && <button className="text-primary underline" onClick={() => void openApplicationDocument(a.cv_file_path, 'CV')}>View / download CV</button>}{a.cover_letter_file_path && <button className="text-primary underline" onClick={() => void openApplicationDocument(a.cover_letter_file_path, 'Cover letter')}>View / download cover letter</button>}{!a.cv_file_path && a.cv_url && <a className="text-primary underline" href={a.cv_url} target="_blank" rel="noreferrer">Legacy CV / portfolio link</a>}{a.linkedin_url && <a className="text-primary underline" href={a.linkedin_url} target="_blank" rel="noreferrer">LinkedIn</a>}</div>}{a.cover_letter && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{a.cover_letter}</p>}
          <label className="block space-y-1 text-sm">Internal notes<textarea className={inputClass} rows={2} defaultValue={a.admin_notes || ''} onBlur={e => { if (e.target.value !== (a.admin_notes || '')) void updateApplication(a, { admin_notes: e.target.value }); }} /></label>
        </article>)}
      </section>}
    </div>
  );
}
