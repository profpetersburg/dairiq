'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Building2, CheckCircle2, Loader2, RefreshCw, ShieldAlert, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';

type Clinic = {
  id: string;
  legal_name: string;
  display_name: string;
  registration_number: string | null;
  country: string;
  county: string | null;
  town: string | null;
  phone: string | null;
  email: string | null;
  status: 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
  created_at: string;
};

export default function VetClinicApprovalsPage() {
  const { user } = useAuth();
  const [authorised, setAuthorised] = useState(false);
  const [checking, setChecking] = useState(true);
  const [loading, setLoading] = useState(false);
  const [clinics, setClinics] = useState<Clinic[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const { data: isAdmin, error: roleError } = await supabase.rpc('is_platform_super_admin');
      if (roleError) throw roleError;
      setAuthorised(Boolean(isAdmin));
      if (!isAdmin) return;
      const { data, error } = await supabase.from('vet_clinics')
        .select('id, legal_name, display_name, registration_number, country, county, town, phone, email, status, created_at')
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) throw error;
      setClinics((data ?? []) as Clinic[]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not load clinic registrations');
    } finally {
      setLoading(false);
      setChecking(false);
    }
  }, [user]);

  useEffect(() => { void load(); }, [load]);

  const setStatus = async (clinic: Clinic, status: 'ACTIVE' | 'SUSPENDED') => {
    setBusyId(clinic.id);
    try {
      const { error } = await supabase.from('vet_clinics')
        .update({ status, updated_at: new Date().toISOString() })
        .eq('id', clinic.id)
        .eq('status', clinic.status);
      if (error) throw error;
      toast.success(status === 'ACTIVE' ? 'Clinic approved' : 'Clinic suspended');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update clinic status');
    } finally {
      setBusyId(null);
    }
  };

  if (checking) return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  if (!authorised) return (
    <div className="mx-auto flex max-w-xl flex-col items-center justify-center py-20 text-center">
      <ShieldAlert className="mb-4 h-10 w-10 text-danger-600" />
      <h1 className="font-display text-xl font-semibold">Platform administrator access required</h1>
      <p className="mt-2 text-sm text-muted-foreground">Clinic verification is restricted to DairiQ platform super administrators.</p>
    </div>
  );

  return (
    <div className="mx-auto max-w-[90rem] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <div className="space-y-2">
        <Button asChild variant="ghost" size="sm" className="-ml-2"><Link href="/app/vet/admin/billing"><ArrowLeft className="mr-2 h-4 w-4" />Back to veterinary administration</Link></Button>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2"><Building2 className="h-6 w-6 text-leaf-700" /><div><h1 className="font-display text-2xl font-bold">Veterinary clinic approvals</h1><p className="text-sm text-muted-foreground">Review practice registrations before they can use clinic subscriptions and services.</p></div></div>
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>{loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}Refresh</Button>
        </div>
      </div>
      {clinics.length === 0 ? <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">No clinic registrations have been submitted.</CardContent></Card> : (
        <div className="space-y-3">
          {clinics.map((clinic) => (
            <Card key={clinic.id} className="rounded-2xl border-border/80 shadow-[0_1px_3px_rgba(15,61,46,0.035)]"><CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">{clinic.display_name}</h2><Badge variant={clinic.status === 'ACTIVE' ? 'default' : clinic.status === 'SUSPENDED' ? 'destructive' : 'secondary'}>{clinic.status}</Badge></div>
                <p className="text-sm text-muted-foreground">{clinic.legal_name}</p>
                <p className="text-xs text-muted-foreground">{[clinic.town, clinic.county, clinic.country].filter(Boolean).join(', ') || 'Location not supplied'}{clinic.registration_number ? ` · Registration: ${clinic.registration_number}` : ''}</p>
                <p className="text-xs text-muted-foreground">{clinic.email || 'No email'}{clinic.phone ? ` · ${clinic.phone}` : ''} · Submitted {new Date(clinic.created_at).toLocaleDateString()}</p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                {clinic.status === 'PENDING' && <Button size="sm" onClick={() => void setStatus(clinic, 'ACTIVE')} disabled={busyId === clinic.id}>{busyId === clinic.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}Approve clinic</Button>}
                {clinic.status === 'ACTIVE' && <Button size="sm" variant="outline" onClick={() => void setStatus(clinic, 'SUSPENDED')} disabled={busyId === clinic.id}>{busyId === clinic.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <XCircle className="mr-2 h-4 w-4" />}Suspend</Button>}
                {clinic.status === 'SUSPENDED' && <Button size="sm" variant="outline" onClick={() => void setStatus(clinic, 'ACTIVE')} disabled={busyId === clinic.id}>Reactivate</Button>}
              </div>
            </CardContent></Card>
          ))}
        </div>
      )}
    </div>
  );
}
