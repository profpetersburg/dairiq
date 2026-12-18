'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import {
  Loader2, AlertTriangle, Truck, Search, IdCard, Phone, Mail, MapPin,
  ShieldCheck, XCircle, Ban, RotateCcw, CalendarClock, Users, ExternalLink,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { usePreferences } from '@/lib/preferences-context';
import {
  fetchDriverReviewQueue, fetchDriverKycDocuments, driverKycDocumentUrl, reviewDriverVerification,
  formatDate, driverVerificationTone, vehicleLabelKey,
  type DriverReviewRow, type DriverVerificationStatus, type DriverKycDocument,
} from '@/lib/marketplace';
import { cn } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import { latestDocuments, submittedAfterReview } from '@/components/driver/document-rules';

type Filter = 'PENDING_VERIFICATION' | 'UPDATED_DOCUMENTS' | 'VERIFIED' | 'SUSPENDED' | 'ALL';

const FILTERS: Filter[] = ['PENDING_VERIFICATION', 'UPDATED_DOCUMENTS', 'VERIFIED', 'SUSPENDED', 'ALL'];

/**
 * Platform review of drivers. A registered driver is inert until this screen verifies
 * them: `assign_order_to_driver` refuses anyone whose status is not VERIFIED, so without
 * this the driver portal leads to a dead end.
 */
export default function MarketplaceDriversTab() {
  const { t } = usePreferences();

  const [filter, setFilter] = useState<Filter>('PENDING_VERIFICATION');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<DriverReviewRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [updatedDrivers,setUpdatedDrivers]=useState<Set<string>|null>(null);
  const [reviewCutoffs,setReviewCutoffs]=useState<Map<string,string>>(new Map());

  const [reviewing, setReviewing] = useState<DriverReviewRow | null>(null);
  const [notes, setNotes] = useState('');
  const [expiry, setExpiry] = useState('');
  const [reviewDocuments, setReviewDocuments] = useState<(DriverKycDocument & { signedUrl: string | null })[]>([]);
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [busy, setBusy] = useState<DriverVerificationStatus | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    setUpdatedDrivers(null);
    try {
      const reviewRows=await fetchDriverReviewQueue();setRows(reviewRows);
      // Only metadata is needed to find new uploads; no storage URLs or document bodies.
      try{
        const candidates=reviewRows.filter(r=>r.verification_status!=='PENDING_VERIFICATION');
        const updated=new Set<string>();
        const cutoffs=new Map<string,string>();
        for(let i=0;i<candidates.length;i+=100){
          const chunk=candidates.slice(i,i+100);
          const ids=chunk.map(r=>r.driver_id);
          // The last explicit administrator decision is the cutoff, including rejected,
          // suspended or expired drivers who have never been approved. Verified-at is
          // the fallback for older records without a corresponding audit event.
          const times=new Map<string,string>();
          for(const row of chunk)if(row.verified_at)times.set(row.driver_id,row.verified_at);
          for(let offset=0;;offset+=1000){
            const {data,error}=await supabase.from('marketplace_audit_events').select('entity_id,created_at').eq('action','DRIVER_VERIFICATION_CHANGED').eq('entity_type','delivery_driver').in('entity_id',ids).order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+999);
            if(error)throw error;
            for(const event of data??[]){const prev=times.get(event.entity_id);if(!prev||Date.parse(event.created_at)>Date.parse(prev))times.set(event.entity_id,event.created_at)}
            if(!data||data.length<1000)break;
          }
          times.forEach((time,id)=>cutoffs.set(id,time));
          const withCutoff=ids.filter(id=>times.has(id));
          if(!withCutoff.length)continue;
          const fromDate=Array.from(times.values()).sort((a,b)=>Date.parse(a)-Date.parse(b))[0];
          for(let offset=0;;offset+=1000){
            const {data,error}=await supabase.from('driver_kyc_documents').select('driver_id,created_at').in('driver_id',withCutoff).gt('created_at',fromDate).order('created_at',{ascending:true}).order('id',{ascending:true}).range(offset,offset+999);
            if(error)throw error;
            for(const doc of data??[])if(submittedAfterReview(doc.created_at,times.get(doc.driver_id)??null))updated.add(doc.driver_id);
            if(!data||data.length<1000)break;
          }
        }
        setReviewCutoffs(cutoffs);
        setUpdatedDrivers(updated);
      }catch{setUpdatedDrivers(null)}
    } catch {
      setFailed(true);
      setRows([]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo(() => {
    const base = { PENDING_VERIFICATION: 0, VERIFIED: 0, REJECTED: 0, SUSPENDED: 0, EXPIRED: 0 };
    for (const r of rows) base[r.verification_status] += 1;
    return base;
  }, [rows]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === 'UPDATED_DOCUMENTS') {
        if(!updatedDrivers?.has(r.driver_id))return false;
      } else if (filter === 'SUSPENDED') {
        if (!['SUSPENDED', 'REJECTED', 'EXPIRED'].includes(r.verification_status)) return false;
      } else if (filter !== 'ALL' && r.verification_status !== filter) return false;
      if (!needle) return true;
      return [r.full_name, r.phone, r.base_town, r.vehicle_registration, r.email]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(needle));
    });
  }, [rows, filter, search, updatedDrivers]);

  const openReview = async (row: DriverReviewRow) => {
    setReviewing(row);
    setNotes(row.verification_notes ?? '');
    setExpiry(row.verification_status==='VERIFIED'&&row.verification_expires_at?row.verification_expires_at.slice(0,10):'');
    setReviewDocuments([]);
    setDocumentsLoading(true);
    try {
      const docs = await fetchDriverKycDocuments(row.driver_id);
      const withUrls = await Promise.all(docs.map(async (doc) => ({
        ...doc,
        signedUrl: await driverKycDocumentUrl(doc.storage_path),
      })));
      setReviewDocuments(Array.from(latestDocuments(withUrls).values()).flat());
    } catch {
      toast.error('Could not load driver verification documents.');
    } finally {
      setDocumentsLoading(false);
    }
  };

  const decide = async (status: DriverVerificationStatus) => {
    if (!reviewing) return;
    if (status === 'REJECTED' && !notes.trim()) {
      toast.error(t('mp.dvr.notesRequired'));
      return;
    }
    setBusy(status);
    try {
      await reviewDriverVerification({
        driverId: reviewing.driver_id,
        status,
        notes: notes.trim() || undefined,
        expiresAt: status === 'VERIFIED' ? expiry && expiry!==reviewing.verification_expires_at?.slice(0,10) ? new Date(expiry).toISOString() : reviewing.verification_status==='VERIFIED'?reviewing.verification_expires_at:expiry?new Date(expiry).toISOString():null : null,
      });
    } catch {
      setBusy(null);
      toast.error(t('mp.dvr.actionFailed'));
      return;
    }
    setBusy(null);
    const done: Partial<Record<DriverVerificationStatus, string>> = {
      VERIFIED: 'mp.dvr.approved',
      REJECTED: 'mp.dvr.rejected',
      SUSPENDED: 'mp.dvr.suspended',
      PENDING_VERIFICATION: 'mp.dvr.reinstated',
    };
    toast.success(t(done[status] ?? 'mp.dvr.approved'));
    setReviewing(null);
    await load();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-display text-lg font-bold">{t('mp.dvr.title')}</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">{t('mp.dvr.subtitle')}</p>
      </div>

      {failed && (
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
            <p className="flex-1 text-sm text-destructive">{t('mp.dvr.loadFailed')}</p>
            <Button size="sm" variant="outline" onClick={load}>{t('mp.retry')}</Button>
          </CardContent>
        </Card>
      )}

      {!failed && counts.PENDING_VERIFICATION > 0 && (
        <Card className="border-warning/30 bg-warning/5">
          <CardContent className="flex items-start gap-3 p-4">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
            <div>
              <p className="text-sm font-semibold">
                {t('mp.dvr.pendingTitle')} ·{' '}
                {t('mp.dvr.countPending', { count: counts.PENDING_VERIFICATION })}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">{t('mp.dvr.pendingBody')}</p>
            </div>
          </CardContent>
        </Card>
      )}

      {updatedDrivers===null&&!failed&&<p role="status" className="text-sm text-warning">{t('mp.drv.docs.adminLoadFailed')}</p>}
      {!!updatedDrivers?.size&&filter!=='UPDATED_DOCUMENTS'&&<Button variant="outline" className="min-h-11" onClick={()=>setFilter('UPDATED_DOCUMENTS')}>{t('mp.drv.docs.adminUpdated')} ({updatedDrivers.size})</Button>}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-1 gap-1 overflow-x-auto rounded-lg border border-border p-1">
          {FILTERS.map((key) => {
            const badge =
              key === 'UPDATED_DOCUMENTS' ? updatedDrivers?.size??'—' : key === 'ALL'
                ? rows.length
                : key === 'SUSPENDED'
                  ? counts.SUSPENDED + counts.REJECTED + counts.EXPIRED
                  : counts[key];
            return (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                disabled={key==='UPDATED_DOCUMENTS'&&updatedDrivers===null}
                className={cn(
                  'flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                  filter === key
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:bg-muted'
                )}
              >
                {key === 'UPDATED_DOCUMENTS'? t('mp.drv.docs.adminUpdated'):key === 'ALL' ? t('mp.dvr.filterAll') : t(`mp.drv.verification.${key}`)}
                <span className="tabular-nums opacity-70">{badge}</span>
              </button>
            );
          })}
        </div>
        <div className="relative sm:w-72">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('mp.dvr.searchPlaceholder')}
            className="pl-8"
          />
        </div>
      </div>

      {visible.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-14 text-center">
            <Truck className="h-8 w-8 text-muted-foreground/60" />
            <p className="text-sm font-medium">{t('mp.dvr.emptyTitle')}</p>
            <p className="max-w-sm text-xs text-muted-foreground">{t('mp.dvr.emptyBody')}</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {visible.map((row) => (
            <Card key={row.driver_id}>
              <CardContent className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{row.full_name}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {t(vehicleLabelKey(row.vehicle_type))}
                      {row.vehicle_registration ? ` · ${row.vehicle_registration}` : ''}
                    </p>
                  </div>
                  <Badge
                    variant="outline"
                    className={cn('shrink-0 text-xs', driverVerificationTone(row.verification_status))}
                  >
                    {t(`mp.drv.verification.${row.verification_status}`)}
                  </Badge>
                </div>

                <div className="grid gap-1.5 text-xs text-muted-foreground sm:grid-cols-2">
                  <span className="flex items-center gap-1.5">
                    <Phone className="h-3 w-3 shrink-0" />
                    <span className="truncate">{row.phone}</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Mail className="h-3 w-3 shrink-0" />
                    <span className="truncate">{row.email || '—'}</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <IdCard className="h-3 w-3 shrink-0" />
                    <span className="truncate">
                      {row.id_number || t('mp.dvr.noIdNumber')}
                    </span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <MapPin className="h-3 w-3 shrink-0" />
                    <span className="truncate">
                      {row.base_town || t('mp.dvr.noTown')}
                      {row.base_county ? `, ${row.base_county}` : ''}
                    </span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Users className="h-3 w-3 shrink-0" />
                    {t('mp.dvr.linkedValue', { count: Number(row.linked_suppliers) })}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Truck className="h-3 w-3 shrink-0" />
                    {row.completed_deliveries}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span>{t(`mp.dvr.route.${row.onboarding_route}`)}</span>
                  <span>·</span>
                  <span>{t('mp.dvr.registeredOn', { date: formatDate(row.created_at) })}</span>
                  {row.verification_expires_at && (
                    <>
                      <span>·</span>
                      <span className="flex items-center gap-1">
                        <CalendarClock className="h-3 w-3" />
                        {t('mp.dvr.expiresOn', { date: formatDate(row.verification_expires_at) })}
                      </span>
                    </>
                  )}
                </div>

                {row.verification_notes && (
                  <p className="rounded-md border border-border bg-muted/40 px-2.5 py-2 text-xs text-muted-foreground">
                    {row.verification_notes}
                  </p>
                )}

                {row.has_open_assignment && row.verification_status === 'VERIFIED' && (
                  <p className="flex items-start gap-1.5 text-xs text-warning">
                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                    {t('mp.dvr.openAssignmentWarn')}
                  </p>
                )}

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-xs text-muted-foreground">
                    {row.accepts_location_tracking ? t('mp.dvr.trackingYes') : t('mp.dvr.trackingNo')}
                  </span>
                  <Button size="sm" variant="outline" onClick={() => openReview(row)}>
                    <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
                    {t('mp.dvr.review')}
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {reviewing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => !busy && setReviewing(null)}
          />
          <Card className="relative w-full max-w-lg">
            <CardContent className="max-h-[85vh] space-y-4 overflow-y-auto p-5">
              <div>
                <p className="font-semibold">{t('mp.dvr.reviewTitle')}</p>
                <p className="mt-1 text-sm text-muted-foreground">{t('mp.dvr.reviewBody')}</p>
              </div>

              <div className="space-y-2 rounded-lg border border-border bg-muted/40 px-3 py-3 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-semibold text-foreground">{reviewing.full_name}</span>
                  <Badge
                    variant="outline"
                    className={cn('text-xs', driverVerificationTone(reviewing.verification_status))}
                  >
                    {t(`mp.drv.verification.${reviewing.verification_status}`)}
                  </Badge>
                </div>
                <div className="grid gap-1.5 text-muted-foreground sm:grid-cols-2">
                  <span>{t('mp.dvr.contact')}: {reviewing.phone}</span>
                  <span>{t('mp.dvr.identity')}: {reviewing.id_number || t('mp.dvr.noIdNumber')}</span>
                  <span>
                    {t('mp.dvr.vehicle')}: {t(vehicleLabelKey(reviewing.vehicle_type))}
                    {reviewing.vehicle_registration ? ` · ${reviewing.vehicle_registration}` : ''}
                  </span>
                  <span>
                    {t('mp.dvr.base')}: {reviewing.base_town || t('mp.dvr.noTown')}
                    {reviewing.base_county ? `, ${reviewing.base_county}` : ''}
                  </span>
                </div>
                <div className="border-t border-border pt-2 text-muted-foreground">
                  {reviewing.licence_number
                    ? `${t('mp.dvr.identity')} · ${reviewing.licence_number}`
                    : t('mp.dvr.noLicence')}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-sm font-medium">Uploaded verification documents</p>
                {documentsLoading ? (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />Loading documents…</div>
                ) : reviewDocuments.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No documents have been linked to this driver application.</p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {reviewDocuments.map((doc) => (
                      <div key={doc.id} className="space-y-2 rounded-md border border-border p-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 text-xs"><p className="font-semibold break-words">{t('mp.drv.ui.doc.'+doc.document_type)}</p><p className="text-muted-foreground">{formatDate(doc.created_at)} · {latestDocuments(reviewDocuments).get(doc.document_type)?.[0]?.id===doc.id?t('mp.drv.docs.latestVersion'):t('mp.drv.docs.previousVersion')}</p>{submittedAfterReview(doc.created_at,reviewCutoffs.get(reviewing.driver_id)??reviewing.verified_at)&&<Badge variant="outline" className="mt-1 border-warning text-warning">{t('mp.drv.docs.newSubmission')}</Badge>}</div>
                          {doc.signedUrl ? (
                            <a href={doc.signedUrl} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline">
                              View <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : <span className="text-xs text-muted-foreground">Unavailable</span>}
                        </div>
                        {doc.signedUrl && ['driver-selfie', 'vehicle-photo'].includes(doc.document_type) && /\\.(jpe?g|png|webp)$/i.test(doc.storage_path) && (
                          <a href={doc.signedUrl} target="_blank" rel="noreferrer" className="block">
                            <Image src={doc.signedUrl} alt={doc.document_type === 'driver-selfie' ? 'Driver selfie' : 'Registered vehicle'} width={640} height={420} unoptimized className="h-36 w-full rounded-md border object-cover" />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="driver-notes">{t('mp.dvr.notes')}</Label>
                <Textarea
                  id="driver-notes"
                  rows={3}
                  maxLength={1000}
                  value={notes}
                  placeholder={t('mp.dvr.notesPlaceholder')}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="driver-expiry">{t('mp.dvr.expiry')}</Label>
                <Input
                  id="driver-expiry"
                  type="date"
                  value={expiry}
                  onChange={(e) => setExpiry(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">{t('mp.dvr.expiryHint')}</p>
              </div>

              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="ghost" disabled={!!busy} onClick={() => setReviewing(null)}>
                  {t('common.cancel')}
                </Button>
                {reviewing.verification_status === 'VERIFIED' ? (
                  <Button
                    variant="outline"
                    disabled={!!busy}
                    onClick={() => decide('SUSPENDED')}
                  >
                    {busy === 'SUSPENDED' ? (
                      <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Ban className="mr-2 h-3.5 w-3.5" />
                    )}
                    {t('mp.dvr.suspend')}
                  </Button>
                ) : (
                  <Button variant="outline" disabled={!!busy} onClick={() => decide('REJECTED')}>
                    {busy === 'REJECTED' ? (
                      <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <XCircle className="mr-2 h-3.5 w-3.5" />
                    )}
                    {t('mp.dvr.reject')}
                  </Button>
                )}
                {reviewing.verification_status === 'VERIFIED' && reviewDocuments.some(doc=>submittedAfterReview(doc.created_at,reviewCutoffs.get(reviewing.driver_id)??reviewing.verified_at)) && <Button disabled={!!busy||documentsLoading} onClick={()=>decide('VERIFIED')}><ShieldCheck className="mr-2 h-4 w-4"/>{t('mp.drv.docs.adminConfirm')}</Button>}
                {reviewing.verification_status === 'PENDING_VERIFICATION' ? (
                  <Button disabled={!!busy} onClick={() => decide('VERIFIED')}>
                    {busy === 'VERIFIED' ? (
                      <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="mr-2 h-3.5 w-3.5" />
                    )}
                    {t('mp.dvr.approve')}
                  </Button>
                ) : (
                  <Button disabled={!!busy} onClick={() => decide('PENDING_VERIFICATION')}>
                    {busy === 'PENDING_VERIFICATION' ? (
                      <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="mr-2 h-3.5 w-3.5" />
                    )}
                    {t('mp.dvr.reinstate')}
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
