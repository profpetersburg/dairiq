'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Building2, Search, Shield, Users, Store, Truck, Stethoscope, Mail, Phone, Clock, ChevronLeft, ChevronRight, ShieldCheck, AlertTriangle, Trash2, UserX, UserCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';

type Membership = { id: string; name: string; role: string; status: string; organisation_name?: string };
type BusinessProfile = { name?: string | null; status?: string | null; supplier_type?: string | null; county?: string | null; town?: string | null; is_active?: boolean | null; vehicle_type?: string | null; availability?: string | null; qualification?: string | null; registration_number?: string | null };
type DirectoryUser = {
  user_id: string;
  email: string | null;
  phone: string | null;
  display_name: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  email_confirmed_at: string | null;
  is_banned: boolean;
  platform_role: string | null;
  account_types: string[];
  organisations: Membership[];
  farms: Membership[];
  supplier: BusinessProfile | null;
  driver: BusinessProfile | null;
  veterinarian: BusinessProfile | null;
  total_count: number;
};

const PAGE_SIZE = 25;
const accountLabels: Record<string, string> = {
  ACCOUNT: 'Registered account',
  PLATFORM: 'Platform staff',
  ORGANISATION: 'Organisation member',
  FARM: 'Farm member',
  SUPPLIER: 'Supplier',
  DRIVER: 'Driver',
  VETERINARIAN: 'Veterinarian',
};

function dateLabel(value: string | null) {
  return value ? new Date(value).toLocaleDateString() : 'Never';
}

export default function AllUsersTab({
  onOpenPlatformUsers,
  onOpenSecurity,
  canDeleteAccounts,
}: {
  onOpenPlatformUsers: () => void;
  onOpenSecurity: () => void;
  canDeleteAccounts: boolean;
}) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [users, setUsers] = useState<DirectoryUser[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [actionUserId, setActionUserId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError('');
      const { data, error: queryError } = await supabase.rpc('get_platform_user_directory', {
        p_search: search.trim() || null,
        p_limit: PAGE_SIZE,
        p_offset: page * PAGE_SIZE,
      });
      if (!active) return;
      if (queryError) {
        setError(queryError.message);
        setUsers([]);
        setTotal(0);
      } else {
        const rows = (data || []) as DirectoryUser[];
        setUsers(rows);
        setTotal(Number(rows[0]?.total_count || 0));
      }
      setLoading(false);
    }, search ? 250 : 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [search, page, refreshKey]);


  const runUserAction = async (person: DirectoryUser, action: 'deactivate_user' | 'reactivate_user' | 'delete_user') => {
    const label = person.display_name || person.email || person.user_id;
    const promptText = action === 'delete_user'
      ? `Permanently delete the login account for ${label}? This cannot be undone. Historical business and audit records are retained. Type "${person.email || person.user_id}" to confirm.`
      : action === 'deactivate_user'
        ? `Deactivate ${label}? They will immediately lose access. Their records remain available for audit and the account can be reactivated.`
        : `Reactivate ${label} and restore sign-in access?`;
    const confirmation = action === 'delete_user'
      ? window.prompt(promptText)
      : window.confirm(promptText) ? 'confirmed' : null;
    if (confirmation !== (action === 'delete_user' ? (person.email || person.user_id) : 'confirmed')) return;

    setActionUserId(person.user_id);
    const { data, error: invokeError } = await supabase.functions.invoke('platform-account-admin', {
      body: { action, user_id: person.user_id, reason: `${action} from Super Admin user management` },
    });
    setActionUserId(null);
    if (invokeError || data?.error) {
      toast.error(data?.error || invokeError?.message || 'Could not update this user.');
      return;
    }
    toast.success(action === 'delete_user' ? 'User login account permanently deleted.' : action === 'deactivate_user' ? 'User deactivated. Audit and business records were retained.' : 'User reactivated.');
    setRefreshKey((value) => value + 1);
  };

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-primary" />
              <p className="font-semibold">All registered users</p>
              <Badge variant="secondary">{total.toLocaleString()}</Badge>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Search across farmer, organisation, supplier, driver, veterinarian and platform-staff accounts.</p>
          </div>
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => { setSearch(event.target.value); setPage(0); }}
              placeholder="Search name, email, phone, farm or organisation"
              className="w-full pl-9"
              aria-label="Search all platform users"
            />
          </div>
        </CardContent>
      </Card>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="space-y-3" aria-live="polite">
          {[0, 1, 2].map((item) => <div key={item} className="h-32 animate-pulse rounded-xl bg-muted" />)}
        </div>
      ) : users.length === 0 ? (
        <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">No registered users match this search.</CardContent></Card>
      ) : (
        <div className="space-y-3">
          {users.map((person) => (
            <Card key={person.user_id}>
              <CardContent className="space-y-3 p-4">
                <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10">
                      {person.platform_role ? <Shield className="h-5 w-5 text-primary" /> : <Users className="h-5 w-5 text-primary" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="break-words font-medium">{person.display_name || person.email || `User ${person.user_id.slice(0, 8)}`}</p>
                      <p className="break-all text-sm text-muted-foreground">{person.email || 'No email address'}</p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {(person.account_types?.length ? person.account_types : ['ACCOUNT']).map((type) => <Badge key={type} variant="outline">{accountLabels[type] || type}</Badge>)}
                        {person.platform_role && <Badge variant="default">{person.platform_role.replaceAll('_', ' ')}</Badge>}
                        {person.email_confirmed_at ? <Badge variant="secondary">Email verified</Badge> : <Badge variant="outline">Email unverified</Badge>}
                        {person.is_banned && <Badge variant="destructive">Auth access blocked</Badge>}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 sm:justify-end">
                    {person.platform_role && <Button size="sm" variant="outline" onClick={onOpenPlatformUsers}><ShieldCheck className="mr-1.5 h-4 w-4" />Platform access</Button>}
                    {canDeleteAccounts && (
                      <>
                      {person.is_banned ? (
                        <Button size="sm" variant="outline" disabled={actionUserId === person.user_id} onClick={() => runUserAction(person, 'reactivate_user')}>
                          <UserCheck className="mr-1.5 h-4 w-4" />Reactivate
                        </Button>
                      ) : (
                        <Button size="sm" variant="outline" disabled={actionUserId === person.user_id || person.user_id === ''} onClick={() => runUserAction(person, 'deactivate_user')}>
                          <UserX className="mr-1.5 h-4 w-4" />Deactivate
                        </Button>
                      )}
                      <Button size="sm" variant="destructive" disabled={actionUserId === person.user_id} onClick={() => runUserAction(person, 'delete_user')}>
                        <Trash2 className="mr-1.5 h-4 w-4" />Delete account
                      </Button>
                      </>
                    )}
                    {(person.organisations?.length > 0 || person.farms?.length > 0) && <Button size="sm" variant="outline" onClick={onOpenSecurity}><Building2 className="mr-1.5 h-4 w-4" />Membership security</Button>}
                    {person.supplier && <Button size="sm" variant="outline" asChild><Link href="/app/platform/marketplace"><Store className="mr-1.5 h-4 w-4" />Supplier</Link></Button>}
                    {person.driver && <Button size="sm" variant="outline" asChild><Link href="/app/platform/marketplace"><Truck className="mr-1.5 h-4 w-4" />Driver</Link></Button>}
                    {person.veterinarian && <Button size="sm" variant="outline" asChild><Link href="/app/platform/vet-verification"><Stethoscope className="mr-1.5 h-4 w-4" />Vet</Link></Button>}
                  </div>
                </div>

                <div className="grid min-w-0 grid-cols-1 gap-3 border-t border-border pt-3 text-xs sm:grid-cols-2 xl:grid-cols-4">
                  <div className="min-w-0">
                    <p className="font-medium text-muted-foreground">Account activity</p>
                    <p className="mt-1 flex items-center gap-1.5"><Clock className="h-3.5 w-3.5 shrink-0" />Joined {dateLabel(person.created_at)}</p>
                    <p className="mt-1">Last sign-in: {dateLabel(person.last_sign_in_at)}</p>
                  </div>
                  {(person.phone || person.email) && <div className="min-w-0"><p className="font-medium text-muted-foreground">Contact</p>{person.phone && <p className="mt-1 flex items-center gap-1.5 break-all"><Phone className="h-3.5 w-3.5 shrink-0" />{person.phone}</p>}{person.email && <a className="mt-1 inline-flex items-center gap-1.5 text-primary hover:underline" href={`mailto:${person.email}`}><Mail className="h-3.5 w-3.5" />Email user</a>}</div>}
                  {person.organisations?.length > 0 && <div className="min-w-0"><p className="font-medium text-muted-foreground">Organisations</p>{person.organisations.map((org) => <p key={org.id} className="mt-1 break-words">{org.name} · {org.role} ({org.status})</p>)}</div>}
                  {person.farms?.length > 0 && <div className="min-w-0"><p className="font-medium text-muted-foreground">Farms</p>{person.farms.map((farm) => <p key={farm.id} className="mt-1 break-words">{farm.name} · {farm.role} ({farm.status})</p>)}</div>}
                  {person.supplier && <div className="min-w-0"><p className="font-medium text-muted-foreground">Supplier account</p><p className="mt-1 break-words">{person.supplier.name || 'Supplier'} · {person.supplier.status || 'Status unknown'}</p><p>{[person.supplier.town, person.supplier.county].filter(Boolean).join(', ')}</p></div>}
                  {person.driver && <div className="min-w-0"><p className="font-medium text-muted-foreground">Driver account</p><p className="mt-1 break-words">{person.driver.name || 'Driver'} · {person.driver.status || 'Status unknown'}</p><p>{person.driver.vehicle_type || 'Vehicle not registered'} · {person.driver.availability || 'Availability unknown'}</p></div>}
                  {person.veterinarian && <div className="min-w-0"><p className="font-medium text-muted-foreground">Veterinarian account</p><p className="mt-1 break-words">{person.veterinarian.name || 'Veterinarian'} · {person.veterinarian.status || 'Status unknown'}</p><p>{person.veterinarian.qualification || 'Qualification not recorded'}</p></div>}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">Showing {total === 0 ? 0 : page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} of {total.toLocaleString()} users</p>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" disabled={page === 0 || loading} onClick={() => setPage((value) => Math.max(0, value - 1))}><ChevronLeft className="mr-1 h-4 w-4" />Previous</Button>
          <span className="text-xs tabular-nums text-muted-foreground">Page {page + 1} of {pageCount}</span>
          <Button size="sm" variant="outline" disabled={page + 1 >= pageCount || loading} onClick={() => setPage((value) => value + 1)}>Next<ChevronRight className="ml-1 h-4 w-4" /></Button>
        </div>
      </div>
    </div>
  );
}
