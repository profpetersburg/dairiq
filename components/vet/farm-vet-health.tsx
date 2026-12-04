'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Loader2, Stethoscope, Plus, CalendarDays, ShieldAlert, MapPin, BellRing, UserRoundSearch, Search, SlidersHorizontal, BadgeCheck, Clock3,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';
import { respondToFarmVetLink } from '@/lib/vet';
import { VetContactActions } from '@/components/vet/vet-contact-actions';
import { useFarm } from '@/lib/farm-context';
import { usePreferences } from '@/lib/preferences-context';
import {
  fetchVetDirectory, requestFarmVetConnection, fetchFarmVetLinks,
  createServiceRequest, fetchVetServiceRequests, cancelServiceRequest,
  fetchVetAppointments, fetchDiseaseIncidents, createDiseaseIncident, updateIncidentStatus,
  type VetDirectoryEntry, type VetServiceRequest, type VetAppointment, type DiseaseIncident,
} from '@/lib/vet';
import { cn } from '@/lib/utils';

type Animal = { id: string; tag: string; name: string };

const SERVICE_TYPES = ['Routine Visit', 'Emergency', 'Vaccination', 'AI Services', 'Lab Test', 'Other'];
const PRIORITIES = ['ROUTINE', 'URGENT', 'EMERGENCY'] as const;
const SEVERITIES = ['WATCH', 'OUTBREAK'] as const;

export function VetCareSection({ farmId }: { farmId: string }) {
  const { t } = usePreferences();
  const { farm } = useFarm();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [directory, setDirectory] = useState<VetDirectoryEntry[]>([]);
  const [links, setLinks] = useState<Awaited<ReturnType<typeof fetchFarmVetLinks>>>([]);
  const [requests, setRequests] = useState<VetServiceRequest[]>([]);
  const [appointments, setAppointments] = useState<VetAppointment[]>([]);
  const [vetSearch, setVetSearch] = useState('');
  const [serviceFilter, setServiceFilter] = useState('ALL');
  const [emergencyOnly, setEmergencyOnly] = useState(false);
  const [connectingVetId, setConnectingVetId] = useState<string | null>(null);
  const [requestOpen, setRequestOpen] = useState(false);
  const [selectedVetForRequest, setSelectedVetForRequest] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const [dir, lk, req, appt] = await Promise.all([
        fetchVetDirectory(),
        fetchFarmVetLinks(farmId),
        fetchVetServiceRequests({ farmId }),
        fetchVetAppointments({ farmId }),
      ]);
      setDirectory(dir);
      setLinks(lk);
      setRequests(req);
      setAppointments(appt);
    } catch {
      setFailed(true);
    }
    setLoading(false);
  }, [farmId]);

  useEffect(() => { load(); }, [load]);

  const activeVets = links.filter((link) => link.status === 'ACCEPTED');
  const connectedOrPending = new Set(links
    .filter((link) => link.status === 'PENDING' || link.status === 'ACCEPTED')
    .map((link) => link.veterinarian_user_id));
  // Service requests are offered only to vets with an accepted farm relationship.
  const vetNameById = new Map<string, string>();
  activeVets.forEach((link) => vetNameById.set(link.veterinarian_user_id, link.vet_name ?? 'Veterinarian'));
  const vetIds = Array.from(vetNameById.keys());
  const vetOptions = vetIds.map((id) => vetNameById.get(id) ?? 'Veterinarian');
  const availableServices = Array.from(new Set(directory.flatMap((vet) => vet.services_offered ?? []))).sort();
  const filteredDirectory = directory.filter((vet) => {
    const query = vetSearch.trim().toLowerCase();
    const searchable = [vet.full_name, vet.town, vet.sub_county, vet.county, vet.specialisation,
      ...(vet.areas_of_practice ?? []), ...(vet.services_offered ?? [])].filter(Boolean).join(' ').toLowerCase();
    const matchesSearch = !query || searchable.includes(query);
    const matchesService = serviceFilter === 'ALL' || (vet.services_offered ?? []).includes(serviceFilter);
    return matchesSearch && matchesService && (!emergencyOnly || vet.emergency_available);
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (failed) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
          <Stethoscope className="h-10 w-10 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">{t('vet.farm.loadFailed')}</p>
          <Button variant="outline" size="sm" onClick={load}>{t('common.retry')}</Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      {/* Connected veterinarians */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-base font-bold">{t('vet.farm.yourVets')}</h3>
          <Button size="sm" variant="outline" disabled={activeVets.length === 0} onClick={() => { setSelectedVetForRequest(null); setRequestOpen(true); }}>
            <Plus className="mr-1.5 h-4 w-4" />
            {t('vet.farm.newRequest')}
          </Button>
        </div>
        {links.length === 0 ? (
          <Card><CardContent className="py-6 text-center text-sm text-muted-foreground">{t('vet.farm.noVets')}<p className="mt-2 text-xs">Browse the verified directory below and request a connection. Once the vet accepts, you can request visits and other services here.</p></CardContent></Card>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {links.map((l) => (
              <Card key={l.id}>
                <CardContent className="flex flex-wrap items-center gap-3 p-4">
                  <Stethoscope className="h-5 w-5 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{l.vet_name ?? '—'}</p>
                    <p className="truncate text-xs text-muted-foreground">{l.vet_county ?? ''}</p>
                    {l.status === 'PENDING' && <p className="mt-1 text-xs text-gold-700">Waiting for the veterinarian to accept your connection request</p>}
                    {l.status === 'ACCEPTED' && <p className="mt-1 text-xs text-leaf-700">Connected — you can now request veterinary services</p>}
                  </div>
                  <Badge variant="outline" className={cn(
                    'text-xs',
                    l.status === 'ACCEPTED'
                      ? 'border-leaf-200 bg-leaf-50 text-leaf-700'
                      : l.status === 'PENDING'
                        ? 'border-gold-500/30 bg-gold-50 text-gold-700'
                        : 'border-border bg-muted text-muted-foreground'
                  )}>
                    {t(`vet.relStatus.${l.status}`)}
                  </Badge>
                  {l.status === 'ACCEPTED' && (
                    <Button size="sm" variant="outline" onClick={() => { setSelectedVetForRequest(l.veterinarian_user_id); setRequestOpen(true); }}>
                      <CalendarDays className="mr-1.5 h-4 w-4" />Request service
                    </Button>
                  )}
                  {l.status === 'ACCEPTED' && (
                    <VetContactActions
                      farmId={farmId}
                      farmName={farm?.name}
                      vetUserId={l.veterinarian_user_id}
                      vetName={l.vet_name ?? '—'}
                      vetPhone={l.vet_phone ?? null}
                    />
                  )}
                  {(l.status === 'PENDING' || l.status === 'ACCEPTED') && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 text-xs text-muted-foreground"
                      onClick={async () => {
                        try {
                          await respondToFarmVetLink(l.id, l.status === 'PENDING' ? 'DECLINED' : 'ENDED');
                          toast.success(t('vet.farm.linkRemoved'));
                          load();
                        } catch {
                          toast.error(t('vet.farm.linkFailed'));
                        }
                      }}
                    >
                      {l.status === 'PENDING' ? t('vet.farm.cancelInvite') : t('vet.farm.endLink')}
                    </Button>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* Service requests */}
      <section className="space-y-3">
        <h3 className="font-display text-base font-bold">{t('vet.farm.requestsTitle')}</h3>
        {requests.length === 0 ? (
          <Card><CardContent className="py-6 text-center text-sm text-muted-foreground">{t('vet.farm.noRequests')}</CardContent></Card>
        ) : (
          <div className="space-y-3">
            {requests.map((r) => (
              <Card key={r.id}>
                <CardContent className="flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{r.service_type}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {links.find((link) => link.veterinarian_user_id === r.veterinarian_user_id)?.vet_name
                        ? `With ${links.find((link) => link.veterinarian_user_id === r.veterinarian_user_id)?.vet_name}`
                        : 'Veterinarian'}{r.preferred_date ? ` · Preferred date: ${r.preferred_date}` : ''}
                    </p>
                    {r.description && <p className="line-clamp-2 text-xs text-muted-foreground">{r.description}</p>}
                    {r.response_note && (
                      <p className="mt-1 truncate text-xs text-muted-foreground">{r.response_note}</p>
                    )}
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
                  {r.status === 'ACCEPTED' && r.veterinarian_user_id && (
                    <VetContactActions
                      farmId={farmId}
                      farmName={farm?.name}
                      vetUserId={r.veterinarian_user_id}
                      vetName={links.find((link) => link.veterinarian_user_id === r.veterinarian_user_id)?.vet_name ?? 'Veterinarian'}
                      vetPhone={links.find((link) => link.veterinarian_user_id === r.veterinarian_user_id)?.vet_phone ?? null}
                    />
                  )}
                  {r.status === 'PENDING' && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 text-xs text-muted-foreground"
                      onClick={async () => {
                        try {
                          await cancelServiceRequest(r.id);
                          toast.success(t('vet.farm.cancelled'));
                          load();
                        } catch {
                          toast.error(t('vet.farm.cancelFailed'));
                        }
                      }}
                    >
                      {t('vet.farm.cancel')}
                    </Button>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* Appointments */}
      <section className="space-y-3">
        <h3 className="font-display text-base font-bold">{t('vet.farm.appointmentsTitle')}</h3>
        {appointments.length === 0 ? (
          <Card><CardContent className="py-6 text-center text-sm text-muted-foreground">{t('vet.farm.noAppointments')}</CardContent></Card>
        ) : (
          <div className="space-y-3">
            {appointments.map((a) => (
              <Card key={a.id}>
                <CardContent className="flex flex-wrap items-center gap-3 p-4">
                  <CalendarDays className="h-5 w-5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{a.title}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {new Date(a.scheduled_at).toLocaleString()}{a.animals ? ` · ${a.animals.tag} ${a.animals.name}` : ''}
                    </p>
                  </div>
                  <Badge variant="outline" className="text-xs">{t(`vet.apptStatus.${a.status}`)}</Badge>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* Find a veterinarian */}
      <section className="space-y-4">
        <div className="space-y-1">
          <h3 className="font-display text-base font-bold">{t('vet.farm.findVet')}</h3>
          <p className="text-sm text-muted-foreground">Search verified veterinarians by name, location, specialisation or the service your herd needs. Send a connection request before starting ongoing care.</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(190px,240px)]">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Search veterinarians"
              placeholder="Name, town, county or specialisation"
              value={vetSearch}
              onChange={(e) => setVetSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <Select value={serviceFilter} onValueChange={setServiceFilter}>
            <SelectTrigger aria-label="Filter by service"><SelectValue placeholder="All services" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All services</SelectItem>
              {availableServices.map((service) => <SelectItem key={service} value={service}>{service}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" size="sm" variant={emergencyOnly ? 'default' : 'outline'} onClick={() => setEmergencyOnly((value) => !value)}>
            <SlidersHorizontal className="mr-1.5 h-4 w-4" />
            {emergencyOnly ? 'Showing emergency-ready vets' : 'Emergency availability'}
          </Button>
          <p className="text-xs text-muted-foreground">{filteredDirectory.length} of {directory.length} verified vets</p>
        </div>
        {directory.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-2 py-10 text-center">
              <UserRoundSearch className="h-8 w-8 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">{t('vet.farm.noDirectory')}</p>
              <p className="text-xs text-muted-foreground">Approved veterinarians will appear here once their professional profiles have been verified.</p>
            </CardContent>
          </Card>
        ) : filteredDirectory.length === 0 ? (
          <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">No verified veterinarians match those filters. Try a different search or clear the emergency filter.</CardContent></Card>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {filteredDirectory.map((d) => (
                <Card key={d.user_id}>
                  <CardContent className="space-y-2 p-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><Stethoscope className="h-5 w-5" /></div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-sm font-semibold">{d.full_name ?? 'Veterinarian'}</p>
                          <Badge variant="outline" className="border-leaf-200 bg-leaf-50 text-[10px] text-leaf-700"><BadgeCheck className="mr-1 h-3 w-3" />Verified</Badge>
                        </div>
                        <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                          <MapPin className="h-3 w-3" />{[d.town, d.sub_county, d.county].filter(Boolean).join(', ') || 'Location not provided'}
                        </p>
                      </div>
                      {d.emergency_available && (
                        <Badge variant="outline" className="shrink-0 border-danger-500/25 bg-danger-50 text-xs text-danger-700">
                          {t('vet.farm.emergency')}
                        </Badge>
                      )}
                    </div>
                    {d.specialisation && <p className="text-sm font-medium text-foreground">{d.specialisation}</p>}
                    <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                      {d.years_experience != null && <span className="inline-flex items-center gap-1"><Clock3 className="h-3.5 w-3.5" />{d.years_experience} years' experience</span>}
                      {d.emergency_available && <span className="text-danger-700">Emergency call-outs</span>}
                    </div>
                    {!!d.areas_of_practice?.length && <div className="flex flex-wrap gap-1">{d.areas_of_practice.slice(0, 4).map((area) => <Badge key={area} variant="secondary" className="text-[10px]">{area}</Badge>)}</div>}
                    {!!d.services_offered?.length && <div className="flex flex-wrap gap-1">{d.services_offered.slice(0, 5).map((service) => <Badge key={service} variant="outline" className="text-[10px]">{service}</Badge>)}</div>}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {d.consultation_fee != null && (
                        <span className="text-xs text-muted-foreground" data-numeric>
                          {t('vet.farm.fee', { fee: d.consultation_fee.toLocaleString() })}
                        </span>
                      )}
                      {!connectedOrPending.has(d.user_id) ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={connectingVetId === d.user_id}
                          onClick={async () => {
                            setConnectingVetId(d.user_id);
                            try {
                              await requestFarmVetConnection(farmId, d.user_id, 'SERVICE_REQUEST');
                              toast.success(`Connection request sent to ${d.full_name ?? 'the veterinarian'}. You can track its status under Your veterinarians.`);
                              await load();
                            } catch {
                              toast.error(t('vet.farm.connectionFailed'));
                            } finally {
                              setConnectingVetId(null);
                            }
                          }}
                        >
                          {connectingVetId === d.user_id ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Plus className="mr-1.5 h-4 w-4" />}
                          {t('vet.farm.requestConnection')}
                        </Button>
                      ) : (
                        <Badge variant="outline" className="text-xs">{t('vet.farm.alreadyConnected')}</Badge>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
          </div>
        )}
      </section>

      <NewRequestDialog
        open={requestOpen}
        onOpenChange={setRequestOpen}
        farmId={farmId}
        vetIds={vetIds}
        vetOptions={vetOptions}
        preselectedVetId={selectedVetForRequest}
        onCreated={() => { setRequestOpen(false); setSelectedVetForRequest(null); load(); }}
      />
    </div>
  );
}

function NewRequestDialog({
  open, onOpenChange, farmId, vetIds, vetOptions, preselectedVetId, onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  farmId: string;
  vetIds: string[];
  vetOptions: string[];
  preselectedVetId: string | null;
  onCreated: () => void;
}) {
  const { t } = usePreferences();
  const [vetUserId, setVetUserId] = useState('');
  const [serviceType, setServiceType] = useState(SERVICE_TYPES[0]);
  const [priority, setPriority] = useState<(typeof PRIORITIES)[number]>('ROUTINE');
  const [description, setDescription] = useState('');
  const [preferredDate, setPreferredDate] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) setVetUserId(preselectedVetId ?? '');
  }, [open, preselectedVetId]);

  const submit = async () => {
    if (!vetUserId) return;
    setSaving(true);
    try {
      await createServiceRequest({
        farm_id: farmId,
        veterinarian_user_id: vetUserId,
        service_type: serviceType,
        priority,
        description: description.trim() || undefined,
        preferred_date: preferredDate || undefined,
      });
      toast.success(t('vet.farm.sent'));
      setVetUserId('');
      setDescription('');
      setPreferredDate('');
      onCreated();
    } catch {
      toast.error(t('vet.farm.sendFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('vet.farm.newRequestTitle')}</DialogTitle>
          <p className="text-sm text-muted-foreground">Choose a connected veterinarian and tell them what your herd needs. They will review the request and respond in their vet portal.</p>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>{t('vet.farm.selectVet')}</Label>
            {vetIds.length === 0 && <p className="text-xs text-muted-foreground">You need an accepted veterinarian connection before requesting a service.</p>}
            <Select value={vetUserId} onValueChange={setVetUserId}>
              <SelectTrigger><SelectValue placeholder={t('vet.farm.selectVet')} /></SelectTrigger>
              <SelectContent>
                {vetIds.map((id, i) => (
                  <SelectItem key={id} value={id}>{vetOptions[i] ?? id}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>{t('vet.farm.serviceType')}</Label>
              <Select value={serviceType} onValueChange={setServiceType}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {SERVICE_TYPES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{t('vet.farm.priority')}</Label>
              <Select value={priority} onValueChange={(v) => setPriority(v as (typeof PRIORITIES)[number])}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PRIORITIES.map((p) => <SelectItem key={p} value={p}>{t(`vet.prio.${p}`)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vr-date">{t('vet.farm.preferredDate')}</Label>
            <Input id="vr-date" type="date" value={preferredDate} onChange={(e) => setPreferredDate(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vr-desc">{t('vet.farm.description')}</Label>
            <Textarea id="vr-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
            <Button onClick={submit} disabled={saving || !vetUserId}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('vet.farm.send')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function DiseaseSection({ farmId, animals }: { farmId: string; animals: Animal[] }) {
  const { t } = usePreferences();
  const [incidents, setIncidents] = useState<DiseaseIncident[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      setIncidents(await fetchDiseaseIncidents(farmId));
    } catch {
      setFailed(true);
    }
    setLoading(false);
  }, [farmId]);

  useEffect(() => { load(); }, [load]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (failed) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
          <ShieldAlert className="h-10 w-10 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">{t('vet.farm.loadFailed')}</p>
          <Button variant="outline" size="sm" onClick={load}>{t('common.retry')}</Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-display text-base font-bold">{t('vet.farm.diseaseTitle')}</h3>
        <Button size="sm" onClick={() => setOpen(true)}>
          <Plus className="mr-1.5 h-4 w-4" />
          {t('vet.farm.reportIncident')}
        </Button>
      </div>

      {incidents.length === 0 ? (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">{t('vet.farm.noIncidents')}</CardContent></Card>
      ) : (
        <div className="space-y-3">
          {incidents.map((i) => (
            <Card key={i.id}>
              <CardContent className="space-y-2 p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <ShieldAlert className={cn(
                    'h-5 w-5 shrink-0',
                    i.severity === 'OUTBREAK' ? 'text-danger-600' : 'text-gold-600'
                  )} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{i.disease_name}</p>
                    <p className="truncate text-xs text-muted-foreground" data-numeric>
                      {t('vet.farm.affectedShort', { count: i.affected_count })} · {i.first_detected_on ?? ''}
                    </p>
                  </div>
                  <Badge variant="outline" className={cn(
                    'text-xs',
                    i.severity === 'OUTBREAK'
                      ? 'border-danger-500/25 bg-danger-50 text-danger-700'
                      : 'border-gold-500/30 bg-gold-50 text-gold-700'
                  )}>
                    {t(`vet.sev.${i.severity}`)}
                  </Badge>
                  <Badge variant="outline" className="text-xs">{t(`vet.incidentStatus.${i.status}`)}</Badge>
                </div>
                {i.symptoms && <p className="text-xs text-muted-foreground">{i.symptoms}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  {i.status === 'OPEN' && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        try {
                          await updateIncidentStatus(i.id, 'UNDER_CONTROL');
                          load();
                        } catch {
                          toast.error(t('vet.farm.updateFailed'));
                        }
                      }}
                    >
                      {t('vet.farm.markUnderControl')}
                    </Button>
                  )}
                  {i.status !== 'RESOLVED' && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        try {
                          await updateIncidentStatus(i.id, 'RESOLVED', 'RESOLVED');
                          load();
                        } catch {
                          toast.error(t('vet.farm.updateFailed'));
                        }
                      }}
                    >
                      {t('vet.farm.markResolved')}
                    </Button>
                  )}
                  {!i.notified_authorities && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-xs"
                      onClick={async () => {
                        try {
                          await updateIncidentStatus(i.id, i.status, undefined, true);
                          toast.success(t('vet.farm.notified'));
                          load();
                        } catch {
                          toast.error(t('vet.farm.updateFailed'));
                        }
                      }}
                    >
                      <BellRing className="mr-1.5 h-3.5 w-3.5" />
                      {t('vet.farm.notifyAuthorities')}
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <ReportIncidentDialog
        open={open}
        onOpenChange={setOpen}
        farmId={farmId}
        animals={animals}
        onCreated={() => { setOpen(false); load(); }}
      />
    </div>
  );
}

function ReportIncidentDialog({
  open, onOpenChange, farmId, animals, onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  farmId: string;
  animals: Animal[];
  onCreated: () => void;
}) {
  const { t } = usePreferences();
  const [diseaseName, setDiseaseName] = useState('');
  const [detectedOn, setDetectedOn] = useState(new Date().toISOString().slice(0, 10));
  const [severity, setSeverity] = useState<(typeof SEVERITIES)[number]>('WATCH');
  const [symptoms, setSymptoms] = useState('');
  const [notes, setNotes] = useState('');
  const [animalIds, setAnimalIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!diseaseName.trim()) return;
    setSaving(true);
    try {
      await createDiseaseIncident({
        farm_id: farmId,
        disease_name: diseaseName.trim(),
        first_detected_on: detectedOn || undefined,
        severity,
        affected_count: animalIds.length || 0,
        animal_ids: animalIds.length ? animalIds : undefined,
        symptoms: symptoms.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      toast.success(t('vet.farm.reported'));
      setDiseaseName('');
      setSymptoms('');
      setNotes('');
      setAnimalIds([]);
      onCreated();
    } catch {
      toast.error(t('vet.farm.reportFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('vet.farm.reportIncidentTitle')}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="di-name">{t('vet.farm.diseaseName')}</Label>
            <Input id="di-name" value={diseaseName} onChange={(e) => setDiseaseName(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="di-date">{t('vet.farm.detectedOn')}</Label>
              <Input id="di-date" type="date" value={detectedOn} onChange={(e) => setDetectedOn(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>{t('vet.farm.severity')}</Label>
              <Select value={severity} onValueChange={(v) => setSeverity(v as (typeof SEVERITIES)[number])}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {SEVERITIES.map((s) => <SelectItem key={s} value={s}>{t(`vet.sev.${s}`)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>{t('vet.farm.affected')}</Label>
            <div className="flex flex-wrap gap-1.5">
              {animals.map((a) => {
                const selected = animalIds.includes(a.id);
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => setAnimalIds(selected ? animalIds.filter((id) => id !== a.id) : [...animalIds, a.id])}
                    className={cn(
                      'rounded-full border px-2.5 py-1 text-xs',
                      selected
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-background text-muted-foreground'
                    )}
                  >
                    {a.tag}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="di-symptoms">{t('vet.farm.symptoms')}</Label>
            <Textarea id="di-symptoms" rows={2} value={symptoms} onChange={(e) => setSymptoms(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="di-notes">{t('vet.farm.notes')}</Label>
            <Textarea id="di-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
            <Button onClick={submit} disabled={saving || !diseaseName.trim()}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('vet.farm.report')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
