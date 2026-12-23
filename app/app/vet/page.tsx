'use client';

import { useEffect, useRef, useState } from 'react';
import { appointmentActions, localAppointmentInput, type VetAppointmentAction } from '@/lib/vet-workspace';
import Link from 'next/link';
import {
  Loader2, Stethoscope, MapPin, CalendarDays, ClipboardCheck, ShieldCheck, Clock,
  FileText, Milk, Ban, Building2, ClipboardList, CreditCard, Settings, Receipt, Wallet, Pencil, AlertTriangle, RefreshCw,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import { usePreferences } from '@/lib/preferences-context';
import { VetMessagesSection } from '@/components/vet/vet-chat';
import {
  fetchMyVetProfile, fetchMyVetFarms, fetchVetConsultations, createConsultation,
  saveConsultation, vetStatusTone, fetchVetServiceRequests, respondToServiceRequest,
  fetchVetAppointments, changeVetAppointment, respondToFarmVetLink,
  fetchVetFarmAnimals, fetchVetFarmHealthRecords,
  type VetProfile, type VetFarm, type VetConsultation, type VetServiceRequest, type VetAppointment,
  type VetFarmAnimalRecord, type VetFarmHealthRecord,
  type DiagnosisInput, type TreatmentInput, type VaccinationInput,
  type ProcedureInput, type LabTestInput, type FollowupInput,
} from '@/lib/vet';
import { cn } from '@/lib/utils';

export default function VetWorkspacePage() {
  const { t } = usePreferences();
  const { user } = useAuth();

  const [profile, setProfile] = useState<VetProfile | null>(null);
  const [farms, setFarms] = useState<VetFarm[]>([]);
  const [consultations, setConsultations] = useState<VetConsultation[]>([]);
  const [requests, setRequests] = useState<VetServiceRequest[]>([]);
  const [appointments, setAppointments] = useState<VetAppointment[]>([]);
  const [farmAnimals, setFarmAnimals] = useState<VetFarmAnimalRecord[]>([]);
  const [farmHealthRecords, setFarmHealthRecords] = useState<VetFarmHealthRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const [respondingFarmLinkId, setRespondingFarmLinkId] = useState<string | null>(null);

  const loadAll = async (vetUserId: string) => {
    setLoading(true);
    setFailed(false);
    try {
      const [p, adminResult] = await Promise.all([fetchMyVetProfile(), supabase.rpc('is_platform_super_admin')]);
      setProfile(p);
      setIsPlatformAdmin(Boolean(adminResult.data));
      if (!adminResult.data && p?.verification_status !== 'APPROVED') { setLoading(false); return; }
      const farmList = await fetchMyVetFarms(vetUserId);
      setFarms(farmList);
      const accepted = farmList.filter((f) => f.status === 'ACCEPTED').map((f) => f.farm_id);
      const [consults, reqs, appts, herd, healthRecords] = await Promise.all([
        fetchVetConsultations(accepted),
        fetchVetServiceRequests({ vetUserId }),
        fetchVetAppointments({ vetUserId }),
        fetchVetFarmAnimals(accepted),
        fetchVetFarmHealthRecords(accepted),
      ]);
      setConsultations(consults);
      setRequests(reqs);
      setAppointments(appts);
      setFarmAnimals(herd);
      setFarmHealthRecords(healthRecords);
    } catch {
      setFailed(true);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (user) loadAll(user.id);
  }, [user]);

  const acceptedFarms = farms.filter((f) => f.status === 'ACCEPTED');
  const pendingFarms = farms.filter((f) => f.status === 'PENDING');
  const openConsultations = consultations.filter(
    (c) => c.status === 'SCHEDULED' || c.status === 'IN_PROGRESS'
  );
  const actionableAppointments = appointments.filter((a) => a.status === 'SCHEDULED' || a.status === 'CONFIRMED');
  const pendingRequests = requests.filter((r) => r.status === 'PENDING');


  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (failed) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <Stethoscope className="mb-4 h-12 w-12 text-muted-foreground" />
        <p className="text-muted-foreground">{t('vet.admin.loadFailed')}</p>
        <Button className="mt-4" variant="outline" onClick={() => user && loadAll(user.id)}>
          {t('common.retry')}
        </Button>
      </div>
    );
  }

  if (!isPlatformAdmin && profile?.verification_status !== 'APPROVED') {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <ShieldCheck className="mb-4 h-12 w-12 text-gold-500" />
        <p className="font-medium">{profile ? t(`vet.status.${profile.verification_status}`) : t('vet.onb.title')}</p>
        <p className="mt-2 max-w-md text-sm text-muted-foreground">
          {profile?.rejection_reason || t('vet.onb.submittedBody')}
        </p>
        <Button asChild className="mt-4" variant="outline">
          <Link href="/app/vet/onboarding">Open profile & verification settings</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[90rem] space-y-6">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0F3D2E] via-[#14543D] to-[#1E6B4E] p-6 text-white shadow-lg sm:p-8">
        <div className="pointer-events-none absolute -right-12 -top-16 h-56 w-56 rounded-full border-[28px] border-white/5" />
        <div className="relative flex flex-wrap items-end justify-between gap-5">
          <div className="max-w-2xl">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-white/90"><Stethoscope className="h-3.5 w-3.5" /> DairiQ Veterinary</div>
            <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">{t('nav.vetPortal')}</h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-white/75">{t('desc.vetPortal')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="secondary" size="sm"><Link href="/app/settings#vet-profile"><ShieldCheck className="mr-2 h-4 w-4" />Profile & verification</Link></Button>
            <Button variant="outline" size="sm" className="border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white" onClick={() => user && loadAll(user.id)}><RefreshCw className="mr-2 h-4 w-4" />Refresh workspace</Button>
          </div>
        </div>
      </section>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { href: '#vet-requests', label: t('vet.workspace.requestsTitle'), count: pendingRequests.length, detail: t('vet.workspace.pendingCount') },
          { href: '#vet-appointments', label: t('vet.workspace.appointmentsTitle'), count: actionableAppointments.length, detail: t('vet.workspace.activeCount') },
          { href: '#vet-consultations', label: t('vet.workspace.consultationsTitle'), count: openConsultations.length, detail: t('vet.workspace.activeCount') },
          { href: '#vet-farms', label: t('vet.workspace.farmsTitle'), count: acceptedFarms.length, detail: `${pendingFarms.length} ${t('vet.workspace.pendingCount')}` },
        ].map((item) => (
          <a key={item.href} href={item.href} className="rounded-2xl border bg-card p-4 shadow-sm transition-colors hover:border-primary focus-visible:outline focus-visible:outline-primary">
            <p className="text-sm font-medium">{item.label}</p>
            <p className="mt-1 font-display text-2xl font-bold" data-numeric>{item.count}</p>
            <p className="text-xs text-muted-foreground">{item.detail}</p>
          </a>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {profile?.verification_status === 'APPROVED' && (
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/app/vet/invoices"><Receipt className="mr-2 h-4 w-4" />Invoices</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/app/vet/earnings"><Wallet className="mr-2 h-4 w-4" />Earnings & payouts</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/app/vet/treatments"><ClipboardList className="mr-2 h-4 w-4" />{t('vet.treatments.title', 'Treatment administration')}</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/app/vet/clinic"><Building2 className="mr-2 h-4 w-4" />{t('vet.clinic.title', 'Clinic workspace')}</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/app/vet/billing"><CreditCard className="mr-2 h-4 w-4" />{t('vet.billing.title', 'Billing')}</Link>
            </Button>
          </div>
        )}
        {isPlatformAdmin && (
          <Button asChild variant="outline" size="sm">
            <Link href="/app/vet/admin/billing"><Settings className="mr-2 h-4 w-4" />Veterinary billing settings</Link>
          </Button>
        )}
      </div>

      <section id="vet-requests" className="space-y-3 scroll-mt-24">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold">{t('vet.workspace.requestsTitle')}</h2>
          <Badge variant="outline">{pendingRequests.length} {t('vet.workspace.activeCount')}</Badge>
        </div>
        {requests.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              {t('vet.workspace.noRequests')}
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            {[...requests].sort((a, b) => Number(b.status === 'PENDING') - Number(a.status === 'PENDING')).map((r) => (
              <Card key={r.id}>
                <CardContent className="flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{r.farms?.name ?? '—'} · {r.service_type}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {r.preferred_date ?? ''}{r.description ? ` · ${r.description}` : ''}
                    </p>
                  </div>
                  <Badge variant="outline" className={cn(
                    'text-xs',
                    r.priority === 'EMERGENCY'
                      ? 'border-danger-500/25 bg-danger-50 text-danger-700'
                      : r.priority === 'URGENT'
                        ? 'border-gold-500/30 bg-gold-50 text-gold-700'
                        : 'border-border bg-muted text-muted-foreground'
                  )}>
                    {t(`vet.prio.${r.priority}`)}
                  </Badge>
                  <Badge variant="outline" className="text-xs">{t(`vet.requestStatus.${r.status}`)}</Badge>
                  {r.status === 'PENDING' && (
                    <div className="flex gap-1">
                      <Button size="sm" onClick={async () => {
                        try { await respondToServiceRequest(r.id, 'ACCEPTED'); toast.success(t('vet.workspace.requestAccepted')); loadAll(user!.id); } catch { toast.error(t('vet.workspace.requestFailed')); }
                      }}>{t('vet.workspace.accept')}</Button>
                      <Button size="sm" variant="outline" onClick={async () => {
                        try { await respondToServiceRequest(r.id, 'DECLINED'); toast.success(t('vet.workspace.requestDeclined')); loadAll(user!.id); } catch { toast.error(t('vet.workspace.requestFailed')); }
                      }}>{t('vet.workspace.decline')}</Button>
                    </div>
                  )}
                  {r.status === 'ACCEPTED' && (
                    <Button size="sm" variant="outline" onClick={async () => {
                      try { await respondToServiceRequest(r.id, 'COMPLETED'); toast.success(t('vet.workspace.requestCompleted')); loadAll(user!.id); } catch { toast.error(t('vet.workspace.requestFailed')); }
                    }}>{t('vet.workspace.markCompleted')}</Button>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section id="vet-appointments" className="space-y-3 scroll-mt-24">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold">{t('vet.workspace.appointmentsTitle')}</h2>
          <Badge variant="outline">{actionableAppointments.length} {t('vet.workspace.activeCount')}</Badge>
        </div>
        {appointments.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              {t('vet.workspace.noAppointments')}
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            {[...appointments].sort((a, b) => Number(appointmentActions(b.status).length > 0) - Number(appointmentActions(a.status).length > 0) || (appointmentActions(a.status).length > 0 ? Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at) : Date.parse(b.scheduled_at) - Date.parse(a.scheduled_at))).map((a) => (
              <Card key={a.id}>
                <CardContent className="flex flex-wrap items-center gap-3 p-4">
                  <CalendarDays className="h-5 w-5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{a.farms?.name ?? '—'} · {a.title}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {new Date(a.scheduled_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}{a.animals ? ` · ${a.animals.tag} ${a.animals.name}` : ''}
                    </p>
                  </div>
                  <Badge variant="outline" className="text-xs">{t(`vet.apptStatus.${a.status}`)}</Badge>
                  {profile?.verification_status === 'APPROVED' && a.veterinarian_user_id === user?.id && (
                    <VetAppointmentActions appointment={a} onChanged={(changed) => {
                      setAppointments((prev) => prev.map((row) => row.id === changed.id ? { ...row, ...changed } : row));
                    }} />
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section id="vet-consultations" className="space-y-3 scroll-mt-24">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold">{t('vet.workspace.consultationsTitle')}</h2>
          <Badge variant="outline">{openConsultations.length} {t('vet.workspace.activeCount')}</Badge>
        </div>
        {consultations.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              {t('vet.workspace.noConsultations')}
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            {[...consultations].sort((a, b) => Number(['SCHEDULED', 'IN_PROGRESS'].includes(b.status)) - Number(['SCHEDULED', 'IN_PROGRESS'].includes(a.status))).map((c) => (
              <Card key={c.id}>
                <CardContent className="flex flex-wrap items-center gap-3 p-4">
                  <CalendarDays className="h-5 w-5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {c.farms?.name ?? '—'}
                      {c.animals ? ` — ${c.animals.tag} ${c.animals.name}` : ''}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {new Date(c.scheduled_at).toLocaleString()} · {c.reason || '—'}
                    </p>
                  </div>
                  <Badge variant="outline" className={cn('text-xs',
                    c.status === 'COMPLETED'
                      ? 'border-leaf-200 bg-leaf-50 text-leaf-700'
                      : c.status === 'CANCELLED'
                        ? 'border-border bg-muted text-muted-foreground'
                        : 'border-gold-500/30 bg-gold-50 text-gold-700'
                  )}>
                    {t(`vet.consultationStatus.${c.status}`)}
                  </Badge>
                  {(c.status === 'SCHEDULED' || c.status === 'IN_PROGRESS') && (
                    <CompleteConsultationDialog
                      consultation={c}
                      onSaved={() => user && loadAll(user.id)}
                    />
                  )}
                  {c.status === 'COMPLETED' && (
                    <ConsultationCorrectionActions
                      consultation={c}
                      onChanged={() => user && loadAll(user.id)}
                    />
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>
      <section className="space-y-3">
        <VetMessagesSection role="VET" />
      </section>

      <section id="vet-farms" className="space-y-3 scroll-mt-24">
        <h2 className="font-display text-lg font-bold">{t('vet.workspace.farmsTitle')}</h2>
        {acceptedFarms.length === 0 && pendingFarms.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              {t('vet.workspace.noFarms')}
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {[...acceptedFarms, ...pendingFarms].map((f) => (
              <Card key={f.id}>
                <CardContent className="flex flex-wrap items-center gap-3 p-4">
                  <MapPin className="h-5 w-5 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{f.farm_name}</p>
                    <p className="truncate text-xs text-muted-foreground">{f.farm_location || '—'}</p>
                  </div>
                  <Badge variant="outline" className={cn(
                    'text-xs',
                    f.status === 'ACCEPTED'
                      ? 'border-leaf-200 bg-leaf-50 text-leaf-700'
                      : 'border-gold-500/30 bg-gold-50 text-gold-700'
                  )}>
                    {t(`vet.relStatus.${f.status}`)}
                  </Badge>
                  <p className="w-full text-xs text-muted-foreground">
                    {f.relationship_type === 'APPOINTMENT'
                      ? 'Ongoing veterinary appointment'
                      : f.relationship_type === 'SERVICE_REQUEST'
                        ? 'Service relationship'
                        : 'Temporary veterinary access'}
                  </p>
                  {f.status === 'PENDING' && (
                    <div className="flex w-full flex-wrap gap-2">
                      <Button
                        size="sm"
                        disabled={respondingFarmLinkId === f.id}
                        onClick={async () => {
                          setRespondingFarmLinkId(f.id);
                          try {
                            await respondToFarmVetLink(f.id, 'ACCEPTED');
                            toast.success('Farm connection accepted');
                            await loadAll(user!.id);
                          } catch {
                            toast.error('Could not accept this farm connection. Please try again.');
                          } finally {
                            setRespondingFarmLinkId(null);
                          }
                        }}
                      >
                        {respondingFarmLinkId === f.id ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                        Accept farm
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={respondingFarmLinkId === f.id}
                        onClick={async () => {
                          setRespondingFarmLinkId(f.id);
                          try {
                            await respondToFarmVetLink(f.id, 'DECLINED');
                            toast.success('Farm connection declined');
                            await loadAll(user!.id);
                          } catch {
                            toast.error('Could not decline this farm connection. Please try again.');
                          } finally {
                            setRespondingFarmLinkId(null);
                          }
                        }}
                      >
                        Decline
                      </Button>
                    </div>
                  )}
                  {f.status === 'ACCEPTED' && (
                    <NewConsultationButton
                      farmId={f.farm_id}
                      farmName={f.farm_name}
                      vetUserId={user!.id}
                      onCreated={() => user && loadAll(user.id)}
                    />
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-lg font-bold">Farm herd and health records</h2>
        {acceptedFarms.length === 0 ? (
          <Card><CardContent className="py-6 text-sm text-muted-foreground">Accept a farm connection to view its animal register and clinical history.</CardContent></Card>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {acceptedFarms.map((farmLink) => {
              const herd = farmAnimals.filter((animal) => animal.farm_id === farmLink.farm_id);
              const history = farmHealthRecords.filter((record) => record.farm_id === farmLink.farm_id).slice(0, 5);
              return (
                <Card key={farmLink.id}>
                  <CardContent className="space-y-3 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{farmLink.farm_name}</p>
                        <p className="text-xs text-muted-foreground">{herd.length} animals in register</p>
                      </div>
                      <Badge variant="outline">Accepted access</Badge>
                    </div>
                    <div>
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Herd register</p>
                      {herd.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No animals are currently visible for this farm.</p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {herd.slice(0, 12).map((animal) => (
                            <Link key={animal.id} href={`/app/vet/animals/${animal.id}`} className="inline-flex"><Badge variant="secondary" className="cursor-pointer hover:bg-primary/10">{animal.tag}{animal.name ? ` · ${animal.name}` : ''}</Badge></Link>
                          ))}
                          {herd.length > 12 && <Badge variant="outline">+{herd.length - 12} more</Badge>}
                        </div>
                      )}
                    </div>
                    <div>
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Recent health history</p>
                      {history.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No health events recorded yet.</p>
                      ) : (
                        <div className="space-y-2">
                          {history.map((record) => (
                            <div key={record.id} className="border-t border-border/60 pt-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-sm font-medium">{record.animals?.tag ?? 'Herd'} · {record.event_type}</p>
                                <span className="text-xs text-muted-foreground">{record.date}</span>
                              </div>
                              <p className="text-xs text-muted-foreground">{record.description}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>

    </div>
  );
}


function VetAppointmentActions({ appointment, onChanged }: {
  appointment: VetAppointment;
  onChanged: (appointment: Pick<VetAppointment, 'id' | 'status' | 'scheduled_at'>) => void;
}) {
  const { t } = usePreferences();
  const [action, setAction] = useState<VetAppointmentAction | null>(null);
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const labels: Record<VetAppointmentAction, string> = {
    confirm: t('vet.workspace.confirm'),
    reschedule: t('vet.workspace.rescheduleAppt'),
    cancel: t('vet.workspace.cancelAppt'),
  };
  const start = (next: VetAppointmentAction) => {
    setError('');
    setDate(localAppointmentInput(appointment.scheduled_at));
    setAction(next);
  };
  const save = async () => {
    if (!action || lock.current) return;
    let scheduledAt: string | undefined;
    if (action === 'reschedule') {
      const nextTime = new Date(date);
      if (!Number.isFinite(nextTime.getTime()) || nextTime.getTime() <= Date.now()
        || nextTime.getTime() === Date.parse(appointment.scheduled_at)) {
        setError(t('vet.workspace.invalidAppointmentDate'));
        return;
      }
      scheduledAt = nextTime.toISOString();
    }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const changed = await changeVetAppointment(appointment, action, scheduledAt);
      onChanged({ id: changed.id, status: changed.status, scheduled_at: changed.scheduled_at });
      setAction(null);
      toast.success(t('vet.workspace.appointmentSaved'));
      if (!changed.notification_queued) toast.warning(t('vet.workspace.appointmentNotificationFailed'));
    } catch {
      setError(t('vet.workspace.appointmentChangeFailed'));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return (
    <>
      <div className="flex w-full flex-wrap gap-2 sm:w-auto">
        {appointmentActions(appointment.status).map((item) => (
          <Button key={item} size="sm" variant={item === 'confirm' ? 'default' : 'outline'} disabled={busy} onClick={() => start(item)}>
            {labels[item]}
          </Button>
        ))}
      </div>
      <Dialog open={action !== null} onOpenChange={(open) => { if (!open && !busy) setAction(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{action ? labels[action] : ''} · {appointment.title}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">{t(action === 'reschedule' ? 'vet.workspace.rescheduleApptBody' : action === 'cancel' ? 'vet.workspace.cancelApptBody' : 'vet.workspace.confirmApptBody')}</p>
          {action === 'reschedule' && (
            <div className="space-y-2">
              <Label htmlFor={`appointment-time-${appointment.id}`}>{t('vet.workspace.newAppointmentDate')}</Label>
              <Input id={`appointment-time-${appointment.id}`} type="datetime-local" value={date}
                min={localAppointmentInput(new Date().toISOString())} onChange={(event) => setDate(event.target.value)} disabled={busy} />
              <p className="text-xs text-muted-foreground">{Intl.DateTimeFormat().resolvedOptions().timeZone}</p>
            </div>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setAction(null)}>{t('vet.workspace.back')}</Button>
            <Button variant={action === 'cancel' ? 'destructive' : 'default'} disabled={busy} onClick={() => void save()}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {action ? labels[action] : ''}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}


function ConsultationCorrectionActions({
  consultation, onChanged,
}: {
  consultation: VetConsultation;
  onChanged: () => void;
}) {
  const { t } = usePreferences();
  const [editOpen, setEditOpen] = useState(false);
  const [errorOpen, setErrorOpen] = useState(false);
  const [findings, setFindings] = useState(consultation.findings ?? '');
  const [reason, setReason] = useState(consultation.reason ?? '');
  const [scheduledAt, setScheduledAt] = useState(() => {
    const date = new Date(consultation.scheduled_at);
    return Number.isNaN(date.getTime()) ? '' : new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [changeReason, setChangeReason] = useState('');
  const [saving, setSaving] = useState(false);

  const correct = async () => {
    setSaving(true);
    try {
      const { error } = await supabase.rpc('correct_vet_consultation', {
        p_consultation_id: consultation.id,
        p_reason: changeReason,
        p_findings: findings,
        p_consultation_reason: reason,
        p_scheduled_at: new Date(scheduledAt).toISOString(),
      });
      if (error) throw error;
      toast.success('Consultation corrected. The change has been recorded in the audit trail.');
      setEditOpen(false);
      setChangeReason('');
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not correct this consultation.');
    } finally {
      setSaving(false);
    }
  };

  const markEnteredInError = async () => {
    setSaving(true);
    try {
      const { error } = await supabase.rpc('mark_vet_consultation_entered_in_error', {
        p_consultation_id: consultation.id,
        p_reason: changeReason,
      });
      if (error) throw error;
      toast.success('Consultation marked as entered in error. The record is retained for audit.');
      setErrorOpen(false);
      setChangeReason('');
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not mark this consultation as entered in error.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => {
        setFindings(consultation.findings ?? '');
        setReason(consultation.reason ?? '');
        setChangeReason('');
        setEditOpen(true);
      }}>
        <Pencil className="mr-1.5 h-4 w-4" />Edit
      </Button>
      <Button size="sm" variant="outline" className="text-destructive" onClick={() => {
        setChangeReason('');
        setErrorOpen(true);
      }}>
        <AlertTriangle className="mr-1.5 h-4 w-4" />Entered in error
      </Button>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-1.5rem)] overflow-y-auto sm:max-h-[85vh] sm:w-full sm:max-w-lg">
          <DialogHeader><DialogTitle>Correct consultation</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor={`consult-reason-${consultation.id}`}>Consultation reason</Label>
              <Input id={`consult-reason-${consultation.id}`} value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`consult-date-${consultation.id}`}>Consultation date and time</Label>
              <Input id={`consult-date-${consultation.id}`} type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`consult-findings-${consultation.id}`}>Clinical findings</Label>
              <Textarea id={`consult-findings-${consultation.id}`} rows={4} value={findings} onChange={(e) => setFindings(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`consult-correction-reason-${consultation.id}`}>Reason for correction (required)</Label>
              <Textarea id={`consult-correction-reason-${consultation.id}`} rows={2} value={changeReason} onChange={(e) => setChangeReason(e.target.value)} placeholder="Explain what was entered incorrectly and why it is being changed." />
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="ghost" onClick={() => setEditOpen(false)} disabled={saving}>Cancel</Button>
              <Button onClick={correct} disabled={saving || changeReason.trim().length < 5 || !scheduledAt}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save correction
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={errorOpen} onOpenChange={setErrorOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-1.5rem)] overflow-y-auto sm:max-h-[85vh] sm:w-full sm:max-w-lg">
          <DialogHeader><DialogTitle>Mark consultation as entered in error?</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              This will remove the consultation from active completed work and retain it in the audit history. It cannot be reversed from this screen. Any invoice or administered treatment must be resolved first.
            </p>
            <div className="space-y-1.5">
              <Label htmlFor={`consult-void-reason-${consultation.id}`}>Reason (required)</Label>
              <Textarea id={`consult-void-reason-${consultation.id}`} rows={3} value={changeReason} onChange={(e) => setChangeReason(e.target.value)} placeholder="Explain why this consultation was saved in error." />
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="ghost" onClick={() => setErrorOpen(false)} disabled={saving}>Cancel</Button>
              <Button variant="destructive" onClick={markEnteredInError} disabled={saving || changeReason.trim().length < 5}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Confirm entered in error
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function NewConsultationButton({
  farmId, farmName, vetUserId, onCreated,
}: {
  farmId: string;
  farmName: string;
  vetUserId: string;
  onCreated: () => void;
}) {
  const { t } = usePreferences();
  const [open, setOpen] = useState(false);
  const [animalId, setAnimalId] = useState('');
  const [animals, setAnimals] = useState<{ id: string; tag: string; name: string }[]>([]);
  const [reason, setReason] = useState('');
  const [scheduledAt, setScheduledAt] = useState(() => new Date().toISOString().slice(0, 16));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    (async () => {
      const { data } = await supabase
        .from('animals')
        .select('id, tag, name')
        .eq('farm_id', farmId)
        .order('tag');
      setAnimals((data ?? []) as { id: string; tag: string; name: string }[]);
    })();
  }, [open, farmId]);

  const create = async () => {
    setSaving(true);
    try {
      await createConsultation({
        farm_id: farmId,
        veterinarian_user_id: vetUserId,
        animal_id: animalId || null,
        scheduled_at: new Date(scheduledAt).toISOString(),
        reason: reason.trim(),
      });
      toast.success(t('vet.workspace.created'));
      setOpen(false);
      setReason('');
      setAnimalId('');
      onCreated();
    } catch {
      toast.error(t('vet.workspace.createFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <ClipboardCheck className="mr-1.5 h-4 w-4" />
        {t('vet.workspace.newConsultation')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-1.5rem)] overflow-y-auto sm:max-h-[85vh] sm:w-full sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('vet.workspace.newConsultationTitle', { farm: farmName })}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="nc-animal">{t('vet.workspace.animal')}</Label>
              <select
                id="nc-animal"
                value={animalId}
                onChange={(e) => setAnimalId(e.target.value)}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">{t('vet.workspace.wholeHerd')}</option>
                {animals.map((a) => (
                  <option key={a.id} value={a.id}>{a.tag} — {a.name}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nc-when">{t('vet.workspace.when')}</Label>
              <Input
                id="nc-when"
                type="datetime-local"
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nc-reason">{t('vet.workspace.reason')}</Label>
              <Textarea
                id="nc-reason"
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="ghost" onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
              <Button onClick={create} disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t('vet.workspace.create')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function CompleteConsultationDialog({
  consultation, onSaved,
}: {
  consultation: VetConsultation;
  onSaved: () => void;
}) {
  const { t } = usePreferences();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [findings, setFindings] = useState('');

  const [animals, setAnimals] = useState<{ id: string; tag: string; name: string }[]>([]);
  const [diagnoses, setDiagnoses] = useState<DiagnosisInput[]>([]);
  const [treatments, setTreatments] = useState<TreatmentInput[]>([]);
  const [vaccinations, setVaccinations] = useState<VaccinationInput[]>([]);
  const [procedures, setProcedures] = useState<ProcedureInput[]>([]);
  const [labTests, setLabTests] = useState<LabTestInput[]>([]);
  const [followups, setFollowups] = useState<FollowupInput[]>([]);

  useEffect(() => {
    if (!open) return;
    (async () => {
      const { data } = await supabase
        .from('animals')
        .select('id, tag, name')
        .eq('farm_id', consultation.farm_id)
        .order('tag');
      setAnimals((data ?? []) as { id: string; tag: string; name: string }[]);
    })();
  }, [open, consultation.farm_id]);

  const save = async () => {
    setSaving(true);
    try {
      await saveConsultation({
        consultationId: consultation.id,
        findings,
        diagnoses,
        treatments,
        vaccinations,
        procedures,
        labTests,
        followups,
        clientRequestId: crypto.randomUUID(),
      });
      toast.success(t('vet.workspace.saved'));
      setOpen(false);
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('vet.workspace.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <FileText className="mr-1.5 h-4 w-4" />
        {t('vet.workspace.complete')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] overflow-y-auto sm:max-h-[85vh] sm:w-full sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('vet.workspace.completeTitle')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-5">
            <div className="space-y-1.5">
              <Label htmlFor="cc-findings">{t('vet.workspace.findings')}</Label>
              <Textarea
                id="cc-findings"
                rows={3}
                value={findings}
                onChange={(e) => setFindings(e.target.value)}
              />
            </div>

            <Section title={t('vet.workspace.diagnoses')} onAdd={() => setDiagnoses([...diagnoses, { animal_id: '', diagnosis: '', severity: 'MODERATE' }])} addLabel={t('vet.workspace.addDiagnosis')}>
              {diagnoses.map((d, i) => (
                <EntryGrid key={i} onRemove={() => setDiagnoses(diagnoses.filter((_, j) => j !== i))}>
                  <AnimalSelect animals={animals} value={d.animal_id} onChange={(v) => setDiagnoses(diagnoses.map((x, j) => j === i ? { ...x, animal_id: v } : x))} />
                  <Input placeholder={t('vet.workspace.diagnosisName')} value={d.diagnosis} onChange={(e) => setDiagnoses(diagnoses.map((x, j) => j === i ? { ...x, diagnosis: e.target.value } : x))} />
                  <select
                    value={d.severity}
                    onChange={(e) => setDiagnoses(diagnoses.map((x, j) => j === i ? { ...x, severity: e.target.value as DiagnosisInput['severity'] } : x))}
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  >
                    {(['MILD', 'MODERATE', 'SEVERE', 'CRITICAL'] as const).map((s) => (
                      <option key={s} value={s}>{t(`vet.severity.${s}`)}</option>
                    ))}
                  </select>
                </EntryGrid>
              ))}
            </Section>

            <Section title={t('vet.workspace.treatments')} onAdd={() => setTreatments([...treatments, { animal_id: '', drug_name: '', withdrawal_days_milk: undefined, withdrawal_days_meat: undefined }])} addLabel={t('vet.workspace.addTreatment')}>
              {treatments.map((tr, i) => (
                <EntryGrid key={i} onRemove={() => setTreatments(treatments.filter((_, j) => j !== i))}>
                  <AnimalSelect animals={animals} value={tr.animal_id} onChange={(v) => setTreatments(treatments.map((x, j) => j === i ? { ...x, animal_id: v } : x))} />
                  <Input placeholder={t('vet.workspace.drugName')} value={tr.drug_name} onChange={(e) => setTreatments(treatments.map((x, j) => j === i ? { ...x, drug_name: e.target.value } : x))} />
                  <Input placeholder={t('vet.workspace.dosage')} value={tr.dosage ?? ''} onChange={(e) => setTreatments(treatments.map((x, j) => j === i ? { ...x, dosage: e.target.value } : x))} />
                  <Input placeholder={t('vet.workspace.withdrawalMilk', 'Milk withdrawal (days)')} inputMode="numeric" value={tr.withdrawal_days_milk ?? ''} onChange={(e) => setTreatments(treatments.map((x, j) => j === i ? { ...x, withdrawal_days_milk: e.target.value ? Number(e.target.value) : undefined } : x))} />
                  <Input placeholder={t('vet.workspace.withdrawalMeat', 'Meat withdrawal (days)')} inputMode="numeric" value={tr.withdrawal_days_meat ?? ''} onChange={(e) => setTreatments(treatments.map((x, j) => j === i ? { ...x, withdrawal_days_meat: e.target.value ? Number(e.target.value) : undefined } : x))} />
                  <Input placeholder={t('vet.workspace.productManufacturer', 'Manufacturer')} value={tr.product_manufacturer ?? ''} onChange={(e) => setTreatments(treatments.map((x, j) => j === i ? { ...x, product_manufacturer: e.target.value } : x))} />
                  <Input placeholder={t('vet.workspace.productBatch', 'Product batch / lot')} value={tr.product_batch_number ?? ''} onChange={(e) => setTreatments(treatments.map((x, j) => j === i ? { ...x, product_batch_number: e.target.value } : x))} />
                </EntryGrid>
              ))}
            </Section>

            <Section title={t('vet.workspace.vaccinations')} onAdd={() => setVaccinations([...vaccinations, { animal_id: '', vaccine_name: '' }])} addLabel={t('vet.workspace.addVaccination')}>
              {vaccinations.map((v, i) => (
                <EntryGrid key={i} onRemove={() => setVaccinations(vaccinations.filter((_, j) => j !== i))}>
                  <AnimalSelect animals={animals} value={v.animal_id} onChange={(val) => setVaccinations(vaccinations.map((x, j) => j === i ? { ...x, animal_id: val } : x))} />
                  <Input placeholder={t('vet.workspace.vaccineName')} value={v.vaccine_name} onChange={(e) => setVaccinations(vaccinations.map((x, j) => j === i ? { ...x, vaccine_name: e.target.value } : x))} />
                  <Input placeholder={t('vet.workspace.batchNumber')} value={v.batch_number ?? ''} onChange={(e) => setVaccinations(vaccinations.map((x, j) => j === i ? { ...x, batch_number: e.target.value } : x))} />
                </EntryGrid>
              ))}
            </Section>

            <Section title={t('vet.workspace.procedures')} onAdd={() => setProcedures([...procedures, { animal_id: '', procedure_type: '' }])} addLabel={t('vet.workspace.addProcedure')}>
              {procedures.map((p, i) => (
                <EntryGrid key={i} onRemove={() => setProcedures(procedures.filter((_, j) => j !== i))}>
                  <AnimalSelect animals={animals} value={p.animal_id} onChange={(val) => setProcedures(procedures.map((x, j) => j === i ? { ...x, animal_id: val } : x))} />
                  <Input placeholder={t('vet.workspace.procedureType')} value={p.procedure_type} onChange={(e) => setProcedures(procedures.map((x, j) => j === i ? { ...x, procedure_type: e.target.value } : x))} />
                </EntryGrid>
              ))}
            </Section>

            <Section title={t('vet.workspace.labTests')} onAdd={() => setLabTests([...labTests, { animal_id: '', test_name: '' }])} addLabel={t('vet.workspace.addLabTest')}>
              {labTests.map((l, i) => (
                <EntryGrid key={i} onRemove={() => setLabTests(labTests.filter((_, j) => j !== i))}>
                  <AnimalSelect animals={animals} value={l.animal_id} onChange={(val) => setLabTests(labTests.map((x, j) => j === i ? { ...x, animal_id: val } : x))} />
                  <Input placeholder={t('vet.workspace.testName')} value={l.test_name} onChange={(e) => setLabTests(labTests.map((x, j) => j === i ? { ...x, test_name: e.target.value } : x))} />
                </EntryGrid>
              ))}
            </Section>

            <Section title={t('vet.workspace.followups')} onAdd={() => setFollowups([...followups, { animal_id: '', followup_type: 'RECHECK', due_date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10) }])} addLabel={t('vet.workspace.addFollowup')}>
              {followups.map((f, i) => (
                <EntryGrid key={i} onRemove={() => setFollowups(followups.filter((_, j) => j !== i))}>
                  <AnimalSelect animals={animals} value={f.animal_id} onChange={(val) => setFollowups(followups.map((x, j) => j === i ? { ...x, animal_id: val } : x))} />
                  <Input type="date" value={f.due_date} onChange={(e) => setFollowups(followups.map((x, j) => j === i ? { ...x, due_date: e.target.value } : x))} />
                </EntryGrid>
              ))}
            </Section>

            <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
              <Button variant="ghost" onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
              <Button onClick={save} disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t('vet.workspace.saveRecord')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Section({
  title, onAdd, addLabel, children,
}: {
  title: string;
  onAdd: () => void;
  addLabel: string;
  children: React.ReactNode;
}) {
  const { t } = usePreferences();
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold">{title}</p>
        <Button size="sm" variant="outline" onClick={onAdd}>
          {addLabel}
        </Button>
      </div>
      {children}
    </div>
  );
}

function EntryGrid({ children, onRemove }: { children: React.ReactNode; onRemove: () => void }) {
  const { t } = usePreferences();
  return (
    <div className="rounded-lg border border-border p-3">
      <div className="grid gap-2 sm:grid-cols-2">{children}</div>
      <button
        type="button"
        onClick={onRemove}
        className="mt-2 text-xs text-muted-foreground hover:text-destructive"
      >
        {t('common.delete')}
      </button>
    </div>
  );
}

function AnimalSelect({
  animals, value, onChange,
}: {
  animals: { id: string; tag: string; name: string }[];
  value: string;
  onChange: (v: string) => void;
}) {
  const { t } = usePreferences();
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
      aria-label={t('vet.workspace.animal')}
    >
      <option value="">{t('vet.workspace.selectAnimal')}</option>
      {animals.map((a) => (
        <option key={a.id} value={a.id}>{a.tag} — {a.name}</option>
      ))}
    </select>
  );
}


