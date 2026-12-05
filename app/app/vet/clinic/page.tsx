'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Building2, Plus, MapPin, Users, Loader2, ArrowLeft, Stethoscope, CreditCard } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { useAuth } from '@/lib/auth-context';
import { usePreferences } from '@/lib/preferences-context';
import {
  createVetClinic,
  fetchMyVetClinics,
  fetchVetClinicMemberships,
  fetchVetClinicBranches,
  createVetClinicBranch,
  type VetClinic,
  type VetClinicMembership,
  type VetClinicBranch,
} from '@/lib/vet';

export default function VetClinicWorkspacePage() {
  const { user } = useAuth();
  const { t } = usePreferences();
  const [clinics, setClinics] = useState<VetClinic[]>([]);
  const [memberships, setMemberships] = useState<Record<string, VetClinicMembership[]>>({});
  const [branches, setBranches] = useState<Record<string, VetClinicBranch[]>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [clinicName, setClinicName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [county, setCounty] = useState('');
  const [town, setTown] = useState('');
  const [phone, setPhone] = useState('');
  const [branchNames, setBranchNames] = useState<Record<string, string>>({});
  const [branchSaving, setBranchSaving] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const list = await fetchMyVetClinics();
      setClinics(list);
      const detailRows = await Promise.all(list.map(async (clinic) => {
        const [members, locations] = await Promise.all([
          fetchVetClinicMemberships(clinic.id),
          fetchVetClinicBranches(clinic.id),
        ]);
        return { id: clinic.id, members, locations };
      }));
      setMemberships(Object.fromEntries(detailRows.map((row) => [row.id, row.members])));
      setBranches(Object.fromEntries(detailRows.map((row) => [row.id, row.locations])));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('vet.clinic.loadFailed', 'Could not load clinic workspace'));
    } finally {
      setLoading(false);
    }
  }, [user, t]);

  useEffect(() => { void load(); }, [load]);

  const handleCreate = async () => {
    if (!clinicName.trim() || !legalName.trim()) {
      toast.error(t('vet.clinic.nameRequired', 'Enter the clinic display name and legal name'));
      return;
    }
    setSaving(true);
    try {
      await createVetClinic({
        displayName: clinicName.trim(),
        legalName: legalName.trim(),
        registrationNumber: registrationNumber.trim() || undefined,
        county: county.trim() || undefined,
        town: town.trim() || undefined,
        phone: phone.trim() || undefined,
      });
      toast.success(t('vet.clinic.created', 'Clinic registration submitted'));
      setShowCreate(false);
      setClinicName('');
      setLegalName('');
      setRegistrationNumber('');
      setCounty('');
      setTown('');
      setPhone('');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('vet.clinic.createFailed', 'Could not register clinic'));
    } finally {
      setSaving(false);
    }
  };

  const handleAddBranch = async (clinicId: string) => {
    const name = (branchNames[clinicId] ?? '').trim();
    if (!name) return;
    setBranchSaving(clinicId);
    try {
      await createVetClinicBranch({ clinicId, name, county: clinics.find((c) => c.id === clinicId)?.county ?? undefined });
      setBranchNames((current) => ({ ...current, [clinicId]: '' }));
      const updated = await fetchVetClinicBranches(clinicId);
      setBranches((current) => ({ ...current, [clinicId]: updated }));
      toast.success(t('vet.clinic.branchAdded', 'Branch added'));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('vet.clinic.branchFailed', 'Could not add branch'));
    } finally {
      setBranchSaving(null);
    }
  };

  if (loading) {
    return <div className="flex items-center justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <Button asChild variant="ghost" size="sm" className="-ml-2">
            <Link href="/app/vet"><ArrowLeft className="mr-2 h-4 w-4" />{t('common.back', 'Back to veterinary workspace')}</Link>
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <Building2 className="h-6 w-6 text-leaf-700" />
              <h1 className="text-2xl font-semibold text-foreground">{t('vet.clinic.title', 'Clinic workspace')}</h1>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{t('vet.clinic.subtitle', 'Manage your veterinary practice, team and branches')}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/app/vet/billing"><CreditCard className="mr-2 h-4 w-4" />{t('vet.billing.title', 'Billing')}</Link>
          </Button>
          <Button onClick={() => setShowCreate((value) => !value)}>
            <Plus className="mr-2 h-4 w-4" />{t('vet.clinic.register', 'Register a clinic')}
          </Button>
        </div>
      </div>

      {showCreate && (
        <Card>
          <CardHeader><CardTitle>{t('vet.clinic.registerTitle', 'Register veterinary practice')}</CardTitle></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>{t('vet.clinic.displayName', 'Clinic name')}</Label>
              <Input value={clinicName} onChange={(event) => setClinicName(event.target.value)} placeholder="e.g. Green Valley Veterinary Clinic" />
            </div>
            <div className="space-y-2">
              <Label>{t('vet.clinic.legalName', 'Registered legal name')}</Label>
              <Input value={legalName} onChange={(event) => setLegalName(event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>{t('vet.clinic.registration', 'Registration number')}</Label>
              <Input value={registrationNumber} onChange={(event) => setRegistrationNumber(event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>{t('common.county', 'County')}</Label>
              <Input value={county} onChange={(event) => setCounty(event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>{t('common.town', 'Town')}</Label>
              <Input value={town} onChange={(event) => setTown(event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>{t('common.phone', 'Phone')}</Label>
              <Input value={phone} onChange={(event) => setPhone(event.target.value)} />
            </div>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button variant="outline" onClick={() => setShowCreate(false)} disabled={saving}>{t('common.cancel', 'Cancel')}</Button>
              <Button onClick={handleCreate} disabled={saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t('vet.clinic.submit', 'Submit registration')}</Button>
            </div>
            <p className="text-xs text-muted-foreground sm:col-span-2">{t('vet.clinic.approvalNote', 'Clinic registrations are submitted for platform review. Only approved veterinary professionals can register a clinic.')}</p>
          </CardContent>
        </Card>
      )}

      {clinics.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center py-12 text-center">
            <Stethoscope className="mb-3 h-10 w-10 text-muted-foreground" />
            <h2 className="font-medium">{t('vet.clinic.emptyTitle', 'No clinic workspace yet')}</h2>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">{t('vet.clinic.emptyText', 'Register your veterinary practice to organise colleagues and service locations. Independent vets can continue using the individual veterinary workspace.')}</p>
            <Button className="mt-4" onClick={() => setShowCreate(true)}><Plus className="mr-2 h-4 w-4" />{t('vet.clinic.register', 'Register a clinic')}</Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {clinics.map((clinic) => {
            const team = memberships[clinic.id] ?? [];
            const locations = branches[clinic.id] ?? [];
            return (
              <Card key={clinic.id}>
                <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
                  <div>
                    <CardTitle className="text-lg">{clinic.display_name}</CardTitle>
                    <p className="mt-1 text-sm text-muted-foreground">{clinic.legal_name}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {(clinic.county || clinic.town) && <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" />{[clinic.town, clinic.county, clinic.country].filter(Boolean).join(', ')}</span>}
                      {clinic.registration_number && <span>Reg: {clinic.registration_number}</span>}
                    </div>
                  </div>
                  <Badge variant={clinic.status === 'ACTIVE' ? 'default' : 'secondary'}>{clinic.status}</Badge>
                </CardHeader>
                <CardContent className="space-y-5">
                  <div className="flex items-center gap-2 text-sm font-medium"><Users className="h-4 w-4 text-muted-foreground" />{t('vet.clinic.team', 'Team')} <span className="text-muted-foreground">({team.length})</span></div>
                  <div className="flex flex-wrap gap-2">
                    {team.map((member) => <Badge key={member.id} variant="outline">{member.role.replace('_', ' ')} · {member.status}</Badge>)}
                    {team.length === 0 && <span className="text-sm text-muted-foreground">{t('vet.clinic.noMembers', 'No team members yet')}</span>}
                  </div>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-medium">{t('vet.clinic.branches', 'Branches')}</h3>
                      <Badge variant="outline">{locations.length}</Badge>
                    </div>
                    {locations.map((location) => <div key={location.id} className="flex items-center gap-2 text-sm text-muted-foreground"><MapPin className="h-4 w-4" />{location.name}{location.town ? ` · ${location.town}` : ''}</div>)}
                    {clinic.status === 'ACTIVE' && (
                      <div className="flex gap-2">
                        <Input value={branchNames[clinic.id] ?? ''} onChange={(event) => setBranchNames((current) => ({ ...current, [clinic.id]: event.target.value }))} placeholder={t('vet.clinic.branchPlaceholder', 'New branch name')} />
                        <Button variant="outline" onClick={() => handleAddBranch(clinic.id)} disabled={!branchNames[clinic.id]?.trim() || branchSaving === clinic.id}>
                          {branchSaving === clinic.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                          <span className="sr-only">{t('vet.clinic.addBranch', 'Add branch')}</span>
                        </Button>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
