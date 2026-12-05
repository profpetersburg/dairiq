'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Loader2, ShieldCheck, FileText, Check, X, Ban, RotateCcw, AlertTriangle,
  Search, Play,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useFarm } from '@/lib/farm-context';
import { usePreferences } from '@/lib/preferences-context';
import {
  vetStatusTone, docStatusTone, vetDocumentUrl,
  type VetProfile, type VetDocument, type VetVerificationStatus,
} from '@/lib/vet';
import { cn } from '@/lib/utils';

type Tab = 'pending' | 'approved' | 'all';

const TAB_FILTER: Record<Tab, VetVerificationStatus[]> = {
  pending: ['PENDING', 'UNDER_REVIEW'],
  approved: ['APPROVED', 'SUSPENDED', 'DEACTIVATED'],
  all: [
    'DRAFT', 'PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'SUSPENDED', 'DEACTIVATED',
  ],
};

export default function VetVerificationPage() {
  const { t } = usePreferences();
  const { isPlatformAdmin } = useFarm();

  const [tab, setTab] = useState<Tab>('pending');
  const [search, setSearch] = useState('');
  const [profiles, setProfiles] = useState<VetProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const [reviewing, setReviewing] = useState<VetProfile | null>(null);
  const [docs, setDocs] = useState<VetDocument[]>([]);
  const [reason, setReason] = useState('');
  const [starting, setStarting] = useState(false);
  const [deciding, setDeciding] = useState(false);

  const load = async () => {
    setLoading(true);
    setFailed(false);
    const { data, error } = await supabase
      .from('veterinarian_profiles')
      .select('*')
      .order('updated_at', { ascending: false });
    if (error) {
      // Keep database details out of the UI; log only a safe diagnostic code
      // so production failures can be correlated without exposing profile data.
      console.error('[vet-verification] applications query failed', {
        code: error.code ?? 'UNKNOWN',
      });
      setFailed(true);
    } else {
      setProfiles((data ?? []) as VetProfile[]);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (isPlatformAdmin) load();
    else setLoading(false);
  }, [isPlatformAdmin]);

  const openReview = async (profile: VetProfile) => {
    setReviewing(profile);
    setReason('');
    const { data } = await supabase
      .from('veterinarian_documents')
      .select('*')
      .eq('veterinarian_profile_id', profile.id);
    setDocs((data ?? []) as VetDocument[]);
  };

  const startReview = async () => {
    if (!reviewing) return;
    setStarting(true);
    const { error } = await supabase.rpc('start_vet_review', { p_vet_user_id: reviewing.user_id });
    setStarting(false);
    if (error) {
      toast.error(t('vet.admin.decisionFailed'));
      return;
    }
    toast.success(t('vet.status.UNDER_REVIEW'));
    await load();
    await openReview({ ...reviewing, verification_status: 'UNDER_REVIEW' });
  };

  const decide = async (status: 'APPROVED' | 'REJECTED' | 'SUSPENDED' | 'DEACTIVATED') => {
    if (!reviewing) return;
    const needsReason = status !== 'APPROVED';
    if (needsReason && !reason.trim()) {
      toast.error(t('vet.admin.reasonRequired'));
      return;
    }
    setDeciding(true);
    const { error } = await supabase.rpc('review_vet_application', {
      p_vet_user_id: reviewing.user_id,
      p_status: status,
      p_reason: reason.trim() || null,
    });
    setDeciding(false);
    if (error) {
      toast.error(t('vet.admin.decisionFailed'));
      return;
    }
    toast.success(
      status === 'APPROVED' ? t('vet.admin.approvedToast')
        : status === 'REJECTED' ? t('vet.admin.rejectedToast')
        : status === 'SUSPENDED' ? t('vet.admin.suspendedToast')
        : t('vet.admin.deactivatedToast')
    );
    setReviewing(null);
    await load();
  };

  const openDocument = async (doc: VetDocument) => {
    const url = await vetDocumentUrl(doc.storage_path);
    if (!url) {
      toast.error(t('vet.admin.documentFailed'));
      return;
    }
    window.open(url, '_blank', 'noopener');
  };

  const filtered = useMemo(() => {
    const statuses = TAB_FILTER[tab];
    const q = search.trim().toLowerCase();
    return profiles.filter((p) => {
      if (!statuses.includes(p.verification_status)) return false;
      if (!q) return true;
      return (
        (p.full_name ?? '').toLowerCase().includes(q) ||
        (p.registration_number ?? '').toLowerCase().includes(q) ||
        (p.county ?? '').toLowerCase().includes(q)
      );
    });
  }, [profiles, tab, search]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!isPlatformAdmin) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <ShieldCheck className="mb-4 h-12 w-12 text-muted-foreground" />
        <p className="text-muted-foreground">{t('vet.admin.accessRestricted')}</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold">{t('vet.admin.title')}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">{t('vet.admin.subtitle')}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-lg border border-border p-1">
          {(['pending', 'approved', 'all'] as Tab[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={cn(
                'rounded-md px-3 py-1.5 text-sm transition-colors',
                tab === key
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-muted'
              )}
            >
              {t(key === 'all' ? 'vet.admin.filterAll' : `vet.admin.${key}`)}
            </button>
          ))}
        </div>
        <div className="relative min-w-52 flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('common.search')}
            className="pl-9"
            aria-label={t('common.search')}
          />
        </div>
      </div>

      {failed && (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          <div className="min-w-0 flex-1">
            <p className="text-sm text-destructive">{t('vet.admin.loadFailed')}</p>
            <Button type="button" size="sm" variant="outline" className="mt-2" onClick={load}>
              Retry
            </Button>
          </div>
        </div>
      )}

      {filtered.length === 0 && !failed ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            {t('vet.admin.empty')}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((p) => (
            <Card key={p.id} variant="interactive" onClick={() => openReview(p)}>
              <CardContent className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-medium">{p.full_name || '—'}</p>
                    <Badge variant="outline" className={cn('text-xs', vetStatusTone(p.verification_status))}>
                      {t(`vet.status.${p.verification_status}`)}
                    </Badge>
                    {p.emergency_available && (
                      <Badge variant="outline" className="border-border text-xs text-muted-foreground">
                        {t('vet.onb.emergency')}
                      </Badge>
                    )}
                  </div>
                  <p className="mt-1 truncate text-xs text-muted-foreground">
                    {[p.registration_number, p.county, p.town].filter(Boolean).join(' · ') || '—'}
                  </p>
                </div>
                <Button size="sm" variant="outline">
                  <FileText className="mr-1.5 h-4 w-4" />
                  {t('vet.admin.viewDocument')}
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {reviewing && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-foreground/40 sm:items-center sm:p-6"
          onClick={() => setReviewing(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t('vet.admin.title')}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-border bg-surface p-5 shadow-lg sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-display text-lg font-bold">{reviewing.full_name || '—'}</p>
                <p className="text-xs text-muted-foreground">
                  {[
                    reviewing.qualification,
                    reviewing.institution,
                    reviewing.county,
                  ].filter(Boolean).join(' · ') || '—'}
                </p>
              </div>
              <Badge variant="outline" className={cn('text-xs', vetStatusTone(reviewing.verification_status))}>
                {t(`vet.status.${reviewing.verification_status}`)}
              </Badge>
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">{t('vet.onb.registrationNumber')}</dt>
              <dd className="text-right font-medium">{reviewing.registration_number || '—'}</dd>
              <dt className="text-muted-foreground">{t('vet.onb.yearsExperience')}</dt>
              <dd className="text-right font-medium" data-numeric>{reviewing.years_experience ?? '—'}</dd>
              <dt className="text-muted-foreground">{t('vet.onb.consultationFee')}</dt>
              <dd className="text-right font-medium" data-numeric>
                {reviewing.consultation_fee != null ? `KES ${reviewing.consultation_fee}` : '—'}
              </dd>
              <dt className="text-muted-foreground">{t('vet.onb.specialisation')}</dt>
              <dd className="text-right font-medium">{reviewing.specialisation || '—'}</dd>
            </dl>

            {reviewing.bio && (
              <p className="mt-3 rounded-lg border border-border bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
                {reviewing.bio}
              </p>
            )}

            <div className="mt-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t('vet.onb.reviewDocuments')}
              </p>
              <div className="mt-2 space-y-2">
                {docs.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                    {t('vet.admin.noDocuments')}
                  </p>
                ) : (
                  docs.map((doc) => (
                    <div
                      key={doc.id}
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2.5"
                    >
                      <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <p className="min-w-0 flex-1 truncate text-sm">{t(`vet.docType.${doc.document_type}`)}</p>
                      <Badge variant="outline" className={cn('text-xs', docStatusTone(doc.status))}>
                        {t(`vet.docStatus.${doc.status}`)}
                      </Badge>
                      <Button size="sm" variant="ghost" onClick={() => openDocument(doc)}>
                        {t('vet.admin.openDocument')}
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="mt-4 space-y-1.5">
              <Label htmlFor="vet-reason">{t('vet.admin.reasonLabel')}</Label>
              <Textarea
                id="vet-reason"
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>

            <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-border pt-4">
              {reviewing.verification_status === 'PENDING' && (
                <Button variant="outline" onClick={startReview} disabled={starting}>
                  {starting
                    ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    : <Play className="mr-2 h-4 w-4" />}
                  {starting ? t('vet.admin.reviewing') : t('vet.admin.startReview')}
                </Button>
              )}
              {(reviewing.verification_status === 'PENDING' ||
                reviewing.verification_status === 'UNDER_REVIEW') && (
                <>
                  <Button
                    variant="outline"
                    className="text-destructive hover:bg-destructive/10"
                    onClick={() => decide('REJECTED')}
                    disabled={deciding}
                  >
                    <X className="mr-2 h-4 w-4" />
                    {t('vet.admin.reject')}
                  </Button>
                  <Button onClick={() => decide('APPROVED')} disabled={deciding}>
                    {deciding
                      ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      : <Check className="mr-2 h-4 w-4" />}
                    {t('vet.admin.approve')}
                  </Button>
                </>
              )}
              {reviewing.verification_status === 'APPROVED' && (
                <>
                  <Button
                    variant="outline"
                    className="text-destructive hover:bg-destructive/10"
                    onClick={() => decide('DEACTIVATED')}
                    disabled={deciding}
                  >
                    <Ban className="mr-2 h-4 w-4" />
                    {t('vet.admin.deactivate')}
                  </Button>
                  <Button
                    variant="outline"
                    className="text-destructive hover:bg-destructive/10"
                    onClick={() => decide('SUSPENDED')}
                    disabled={deciding}
                  >
                    <X className="mr-2 h-4 w-4" />
                    {t('vet.admin.suspend')}
                  </Button>
                </>
              )}
              {(reviewing.verification_status === 'REJECTED' ||
                reviewing.verification_status === 'SUSPENDED' ||
                reviewing.verification_status === 'DEACTIVATED') && (
                <Button onClick={() => decide('APPROVED')} disabled={deciding}>
                  {deciding
                    ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    : <RotateCcw className="mr-2 h-4 w-4" />}
                  {t('vet.admin.reinstate')}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
