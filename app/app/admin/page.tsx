'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  Users, Shield, ClipboardList, Settings, Plus, Loader2,
  Mail, Crown, UserCog, UserCheck, Stethoscope, Calculator,
  MoreVertical, Ban, CheckCircle2, XCircle, AlertTriangle, Copy, Link,
  Save,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { supabase } from '@/lib/supabase';
import { useFarm } from '@/lib/farm-context';
import { useAuth } from '@/lib/auth-context';
import { cn } from '@/lib/utils';

type Membership = {
  id: string;
  user_id: string;
  role: string;
  status: string;
  created_at: string;
  email?: string;
};

type AuditEntry = {
  id: string;
  table_name: string;
  record_id: string;
  action: string;
  reason: string;
  created_at: string;
  user_email?: string;
};

type Invitation = {
  id: string;
  email: string;
  role: string;
  status: string;
  token: string;
  created_at: string;
  expires_at: string;
};

const roleConfig: Record<string, { label: string; icon: typeof Crown; color: string }> = {
  FARM_OWNER: { label: 'Farm Owner', icon: Crown, color: 'text-warning' },
  FARM_ADMIN: { label: 'Farm Admin', icon: UserCog, color: 'text-primary' },
  FARM_MANAGER: { label: 'Manager', icon: UserCheck, color: 'text-chart-3' },
  STAFF: { label: 'Staff', icon: Users, color: 'text-muted-foreground' },
  VETERINARIAN: { label: 'Veterinarian', icon: Stethoscope, color: 'text-chart-4' },
  ACCOUNTANT: { label: 'Accountant', icon: Calculator, color: 'text-chart-2' },
};

const roleOptions = ['FARM_ADMIN', 'FARM_MANAGER', 'STAFF', 'VETERINARIAN', 'ACCOUNTANT'];

export default function AdminPage() {
  const { farm, isAdmin, isOwner, refreshFarms } = useFarm();
  const { user } = useAuth();
  const [members, setMembers] = useState<Membership[]>([]);
  const [auditLog, setAuditLog] = useState<AuditEntry[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('STAFF');
  const [inviteError, setInviteError] = useState('');
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteResult, setInviteResult] = useState<{ link: string; emailSent: boolean; emailError?: string } | null>(null);
  const [stats, setStats] = useState({ totalAnimals: 0, activeUsers: 0, pendingInvites: 0, auditEntries: 0 });

  const fetchAll = useCallback(async () => {
    if (!farm) return;
    setLoading(true);

    try {
      const [membersRes, auditRes, invitesRes, animalsRes] = await Promise.all([
        supabase.from('farm_memberships').select('*').eq('farm_id', farm.id).order('created_at', { ascending: true }),
        supabase.from('audit_log').select('*').eq('farm_id', farm.id).order('created_at', { ascending: false }).limit(50),
        supabase.from('farm_invitations').select('*').eq('farm_id', farm.id).order('created_at', { ascending: false }),
        supabase.from('animals').select('id', { count: 'exact' }).eq('farm_id', farm.id),
      ]);

      // Get user emails for members via RPC
      const memberList = (membersRes.data || []) as Membership[];
      const userIds = memberList.map((m) => m.user_id);
      if (user && !userIds.includes(user.id)) userIds.push(user.id);

      let emailMap: Record<string, string> = {};
      if (userIds.length > 0) {
        const { data: emails } = await supabase.rpc('get_user_emails', { p_user_ids: userIds });
        if (emails) {
          emailMap = Object.fromEntries(emails.map((e: any) => [e.user_id, e.email]));
        }
      }

      const enrichedMembers = memberList.map((m) => ({
        ...m,
        email: emailMap[m.user_id] || (m.user_id === user?.id ? user?.email : `User ${m.user_id.slice(0, 8)}`),
      }));
      setMembers(enrichedMembers);

      const auditList = (auditRes.data || []) as AuditEntry[];
      setAuditLog(auditList);

      setInvitations((invitesRes.data || []) as Invitation[]);
      setStats({
        totalAnimals: animalsRes.count || 0,
        activeUsers: enrichedMembers.filter((m) => m.status === 'ACTIVE').length,
        pendingInvites: (invitesRes.data || []).filter((i) => i.status === 'PENDING').length,
        auditEntries: auditRes.count || 0,
      });
    } catch (e) {
      // If any query throws, show empty state rather than crashing
      setMembers([]);
      setAuditLog([]);
      setInvitations([]);
    }
    setLoading(false);
  }, [farm, user]);

  useEffect(() => { fetchAll().catch(() => setLoading(false)); }, [fetchAll]);

  if (!farm) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <Shield className="h-12 w-12 text-muted-foreground mb-4" />
        <p className="text-muted-foreground">Create a farm to access admin settings.</p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <Ban className="h-12 w-12 text-destructive mb-4" />
        <h2 className="font-display text-xl font-semibold mb-2">Access Restricted</h2>
        <p className="text-muted-foreground">You need Farm Owner or Farm Admin access to view this page.</p>
      </div>
    );
  }

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!farm || !user) return;
    setInviteLoading(true);
    setInviteError('');

    // Create invitation
    const { data: inviteData, error } = await supabase.from('farm_invitations').insert({
      farm_id: farm.id,
      email: inviteEmail.trim().toLowerCase(),
      role: inviteRole,
      invited_by: user.id,
      status: 'PENDING',
    }).select('id, token').single();

    if (error) {
      setInviteError(error.message);
      setInviteLoading(false);
      return;
    }

    // Call the edge function to send the email
    let emailSent = false;
    let inviteLink = '';
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/send-invitation`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`,
          'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
        },
        body: JSON.stringify({
          invitationId: inviteData.id,
          email: inviteEmail.trim().toLowerCase(),
          farmName: farm.name,
          roleName: roleConfig[inviteRole]?.label || inviteRole,
          invitedByName: user.email,
          token: inviteData.token,
        }),
      });
      if (response.ok) {
        const result = await response.json();
        emailSent = result.emailSent;
        inviteLink = result.inviteLink || '';
        if (result.emailError) {
          setInviteResult({ link: inviteLink, emailSent, emailError: result.emailError });
        }
      }
    } catch (e) {
      // Email sending failed, but invitation record was created
      console.error('Failed to send invitation email:', e);
    }

    setInviteOpen(false);
    setInviteEmail('');
    setInviteRole('STAFF');
    setInviteLoading(false);
    setInviteResult(prev => prev || { link: inviteLink, emailSent });
    fetchAll();
  };

  const handleRoleChange = async (membershipId: string, newRole: string) => {
    const { error } = await supabase.from('farm_memberships').update({ role: newRole }).eq('id', membershipId);
    if (error) return;
    fetchAll();
  };

  const handleSuspend = async (membershipId: string, currentStatus: string) => {
    const newStatus = currentStatus === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    const { error } = await supabase.from('farm_memberships').update({ status: newStatus }).eq('id', membershipId);
    if (error) return;
    fetchAll();
  };

  const handleCancelInvite = async (inviteId: string) => {
    const { error } = await supabase.from('farm_invitations').update({ status: 'CANCELLED' }).eq('id', inviteId);
    if (error) return;
    fetchAll();
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2">
            <Shield className="h-6 w-6 text-primary" />
            Admin Centre
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Manage users, roles, and farm configuration for {farm.name}
          </p>
        </div>
        <Button onClick={() => setInviteOpen(true)}>
          <Mail className="h-4 w-4 mr-1.5" />
          Invite User
        </Button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-muted-foreground" />
            <p className="text-xs font-medium text-muted-foreground">Active Users</p>
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{stats.activeUsers}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-muted-foreground" />
            <p className="text-xs font-medium text-muted-foreground">Pending Invites</p>
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{stats.pendingInvites}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-muted-foreground" />
            <p className="text-xs font-medium text-muted-foreground">Audit Entries</p>
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{stats.auditEntries}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-muted-foreground" />
            <p className="text-xs font-medium text-muted-foreground">Total Animals</p>
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{stats.totalAnimals}</p>
        </Card>
      </div>

      <Tabs defaultValue="users">
        <TabsList>
          <TabsTrigger value="users">Users & Access</TabsTrigger>
          <TabsTrigger value="permissions">Permissions</TabsTrigger>
          <TabsTrigger value="invitations">Invitations</TabsTrigger>
          <TabsTrigger value="audit">Audit Log</TabsTrigger>
          {isOwner && <TabsTrigger value="settings">Farm Settings</TabsTrigger>}
        </TabsList>

        {/* Users Tab */}
        <TabsContent value="users" className="space-y-3">
          {loading ? (
            <div className="space-y-2">
              {[...Array(3)].map((_, i) => <div key={i} className="h-16 rounded-lg bg-muted animate-pulse" />)}
            </div>
          ) : (
            members.map((m) => {
              const config = roleConfig[m.role] || roleConfig.STAFF;
              const RoleIcon = config.icon;
              const isCurrentUser = m.user_id === user?.id;
              return (
                <Card key={m.id} className="p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted shrink-0">
                        <RoleIcon className={cn('h-5 w-5', config.color)} />
                      </div>
                      <div className="min-w-0">
                        <p className="font-medium truncate">
                          {m.email}
                          {isCurrentUser && <span className="text-muted-foreground text-xs ml-2">(You)</span>}
                        </p>
                        <div className="flex items-center gap-2 mt-0.5">
                          <Badge variant="outline" className="text-xs">{config.label}</Badge>
                          <Badge
                            variant={m.status === 'ACTIVE' ? 'default' : m.status === 'SUSPENDED' ? 'destructive' : 'secondary'}
                            className="text-xs"
                          >
                            {m.status}
                          </Badge>
                        </div>
                      </div>
                    </div>
                    {!isCurrentUser && isAdmin && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="shrink-0">
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuLabel>Change Role</DropdownMenuLabel>
                          {roleOptions.map((r) => (
                            <DropdownMenuItem key={r} onClick={() => handleRoleChange(m.id, r)}>
                              {roleConfig[r]?.label || r}
                            </DropdownMenuItem>
                          ))}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onClick={() => handleSuspend(m.id, m.status)}>
                            {m.status === 'ACTIVE' ? (
                              <><Ban className="h-4 w-4 mr-2" /> Suspend</>
                            ) : (
                              <><CheckCircle2 className="h-4 w-4 mr-2" /> Reactivate</>
                            )}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                </Card>
              );
            })
          )}
        </TabsContent>

        {/* Permissions Matrix Tab */}
        <TabsContent value="permissions">
          <PermissionsMatrix />
        </TabsContent>

        {/* Invitations Tab */}
        <TabsContent value="invitations" className="space-y-3">
          {invitations.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                <Mail className="h-10 w-10 text-muted-foreground mb-3" />
                <p className="font-medium">No invitations yet</p>
                <p className="text-sm text-muted-foreground mt-1">Invite staff to help manage your farm.</p>
              </CardContent>
            </Card>
          ) : (
            invitations.map((inv) => (
              <Card key={inv.id} className="p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium truncate">{inv.email}</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <Badge variant="outline" className="text-xs">
                        {roleConfig[inv.role]?.label || inv.role}
                      </Badge>
                      <Badge
                        variant={inv.status === 'PENDING' ? 'secondary' : inv.status === 'ACCEPTED' ? 'default' : 'destructive'}
                        className="text-xs"
                      >
                        {inv.status}
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        Expires {new Date(inv.expires_at).toLocaleDateString()}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {inv.status === 'PENDING' && (
                      <>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            const link = `${window.location.origin}/signin?invite=${inv.token}`;
                            navigator.clipboard.writeText(link);
                          }}
                        >
                          <Copy className="h-3.5 w-3.5 mr-1" />
                          Copy Link
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => handleCancelInvite(inv.id)}>
                          <XCircle className="h-4 w-4 mr-1" />
                          Cancel
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </Card>
            ))
          )}
        </TabsContent>

        {/* Audit Log Tab */}
        <TabsContent value="audit" className="space-y-3">
          {auditLog.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                <ClipboardList className="h-10 w-10 text-muted-foreground mb-3" />
                <p className="font-medium">No audit entries yet</p>
                <p className="text-sm text-muted-foreground mt-1">Changes to farm data will appear here.</p>
              </CardContent>
            </Card>
          ) : (
            auditLog.map((entry) => (
              <Card key={entry.id} className="p-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted shrink-0">
                    <ClipboardList className="h-4 w-4 text-muted-foreground" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="outline" className="text-xs">{entry.action}</Badge>
                      <Badge variant="secondary" className="text-xs">{entry.table_name}</Badge>
                    </div>
                    {entry.reason && (
                      <p className="text-sm text-muted-foreground mt-1">Reason: {entry.reason}</p>
                    )}
                    <p className="text-xs text-muted-foreground mt-1">
                      {new Date(entry.created_at).toLocaleString()}
                    </p>
                  </div>
                </div>
              </Card>
            ))
          )}
        </TabsContent>

        {/* Settings Tab (Owner only) */}
        {isOwner && (
          <TabsContent value="settings" className="space-y-3">
            <FarmSettingsCard farm={farm} onSaved={refreshFarms} />

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <AlertTriangle className="h-5 w-5 text-warning" />
                  Danger Zone
                </CardTitle>
                <CardDescription>Irreversible actions</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-4">
                  <p className="text-sm font-medium">Transfer Ownership</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Transfer this farm to another member. You will become a Farm Admin after transfer.
                  </p>
                  <p className="text-xs text-muted-foreground mt-2">
                    This feature requires re-authentication and confirmation.
                  </p>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        )}

      </Tabs>

      {/* Invite Result Dialog */}
      <Dialog open={!!inviteResult} onOpenChange={(open) => !open && setInviteResult(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-success" />
              Invitation Sent
            </DialogTitle>
            <DialogDescription>
              {inviteResult?.emailSent
                ? 'An email invitation has been sent. The invitee will receive a link to join your farm.'
                : 'The invitation has been created. Share this link with the person you want to invite:'}
            </DialogDescription>
          </DialogHeader>
          {inviteResult && !inviteResult.emailSent && (
            <div className="space-y-3">
              {inviteResult.emailError && (
                <div className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2">
                  <AlertTriangle className="h-4 w-4 text-destructive shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-medium text-destructive">Email delivery failed</p>
                    <p className="text-xs text-muted-foreground mt-1">{inviteResult.emailError}</p>
                    <p className="text-xs text-muted-foreground mt-1">If the error mentions an unverified domain, go to Contact Settings and change the From Email to an address on a domain you have verified in Resend.</p>
                  </div>
                </div>
              )}
              <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/50 p-3">
                <Link className="h-4 w-4 text-muted-foreground shrink-0" />
                <input
                  readOnly
                  value={inviteResult.link || `${window.location.origin}/signin`}
                  className="flex-1 bg-transparent text-sm text-muted-foreground outline-none truncate"
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    navigator.clipboard.writeText(inviteResult.link || `${window.location.origin}/signin`);
                  }}
                >
                  <Copy className="h-3.5 w-3.5 mr-1" />
                  Copy
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                {inviteResult.emailError
                  ? 'The invitation was created but the email could not be delivered. Share the link below directly with the person you invited.'
                  : 'Email delivery is not configured yet. You can share this link directly with the person you invited.'}
              </p>
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setInviteResult(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Invite Dialog */}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invite User</DialogTitle>
            <DialogDescription>
              Invite a team member to {farm.name}. They will receive an email invitation.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleInvite} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="invite-email">Email Address *</Label>
              <Input
                id="invite-email"
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="john@farm.com"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-role">Role *</Label>
              <Select value={inviteRole} onValueChange={setInviteRole}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {roleOptions.map((r) => (
                    <SelectItem key={r} value={r}>{roleConfig[r]?.label || r}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {inviteRole === 'FARM_ADMIN' && 'Full admin access except ownership transfer and billing.'}
                {inviteRole === 'FARM_MANAGER' && 'Operational management — herd, milk, health, breeding, reports.'}
                {inviteRole === 'STAFF' && 'Day-to-day operations — record milk, health, breeding. No finance or admin access.'}
                {inviteRole === 'VETERINARIAN' && 'Health, treatments, medications, breeding, and medical history.'}
                {inviteRole === 'ACCOUNTANT' && 'Income, expenses, sales, and financial reports only.'}
              </p>
            </div>
            {inviteError && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{inviteError}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setInviteOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={inviteLoading}>
                {inviteLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Send Invitation'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PermissionsMatrix() {
  const roles = ['FARM_OWNER', 'FARM_ADMIN', 'FARM_MANAGER', 'STAFF', 'VETERINARIAN', 'ACCOUNTANT'];
  const permissions = [
    { label: 'View herd & animals', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: true, STAFF: true, VETERINARIAN: true, ACCOUNTANT: false } },
    { label: 'Add & edit animals', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: true, STAFF: true, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'Update animal status', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: true, STAFF: false, VETERINARIAN: true, ACCOUNTANT: false } },
    { label: 'Delete animals', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'Record milk production', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: true, STAFF: true, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'Health & treatments', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: true, STAFF: true, VETERINARIAN: true, ACCOUNTANT: false } },
    { label: 'Breeding records', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: true, STAFF: true, VETERINARIAN: true, ACCOUNTANT: false } },
    { label: 'Finance & revenue', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: true } },
    { label: 'View reports', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: true, STAFF: false, VETERINARIAN: false, ACCOUNTANT: true } },
    { label: 'Invite & manage users', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'Change user roles', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'Data quality & validation', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'View audit log', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'Farm settings', roles: { FARM_OWNER: true, FARM_ADMIN: false, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'Transfer ownership', roles: { FARM_OWNER: true, FARM_ADMIN: false, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'AI insights', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: true, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Shield className="h-5 w-5 text-primary" />
          Role Permissions Matrix
        </CardTitle>
        <CardDescription>What each role can do on your farm</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className="text-left px-3 py-2.5 font-medium text-muted-foreground sticky left-0 bg-card">Permission</th>
                {roles.map((r) => {
                  const config = roleConfig[r];
                  const Icon = config.icon;
                  return (
                    <th key={r} className="px-3 py-2.5 text-center min-w-[80px]">
                      <div className="flex flex-col items-center gap-1">
                        <Icon className={cn('h-4 w-4', config.color)} />
                        <span className="text-xs font-medium">{config.label}</span>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {permissions.map((perm, i) => (
                <tr key={i} className="border-b border-border/50 hover:bg-muted/30">
                  <td className="px-3 py-2.5 text-left sticky left-0 bg-card">{perm.label}</td>
                  {roles.map((r) => (
                    <td key={r} className="px-3 py-2.5 text-center">
                      {perm.roles[r as keyof typeof perm.roles] ? (
                        <CheckCircle2 className="h-4 w-4 text-success mx-auto" />
                      ) : (
                        <XCircle className="h-4 w-4 text-muted-foreground/40 mx-auto" />
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

function FarmSettingsCard({ farm, onSaved }: { farm: { id: string; name: string; location: string; country: string; currency: string }; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(farm.name);
  const [location, setLocation] = useState(farm.location || '');
  const [country, setCountry] = useState(farm.country || '');
  const [currency, setCurrency] = useState(farm.currency || 'KES');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSaved(false);

    const { error: updateError } = await supabase
      .from('farms')
      .update({
        name: name.trim(),
        location: location.trim(),
        country: country.trim(),
        currency: currency.trim(),
      })
      .eq('id', farm.id);

    if (updateError) {
      setError(updateError.message);
    } else {
      setSaved(true);
      await onSaved();
      setTimeout(() => setSaved(false), 3000);
    }
    setSaving(false);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Settings className="h-5 w-5 text-primary" />
          Farm Details
        </CardTitle>
        <CardDescription>Update your farm information</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="farm-name">Farm Name</Label>
              <Input
                id="farm-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Green Pastures Farm"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="farm-location">Location</Label>
              <Input
                id="farm-location"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Nakuru, Kenya"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="farm-country">Country</Label>
              <Input
                id="farm-country"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="Kenya"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="farm-currency">Currency</Label>
              <Select value={currency} onValueChange={setCurrency}>
                <SelectTrigger id="farm-currency"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="KES">KES — Kenyan Shilling</SelectItem>
                  <SelectItem value="USD">USD — US Dollar</SelectItem>
                  <SelectItem value="EUR">EUR — Euro</SelectItem>
                  <SelectItem value="GBP">GBP — British Pound</SelectItem>
                  <SelectItem value="UGX">UGX — Ugandan Shilling</SelectItem>
                  <SelectItem value="TZS">TZS — Tanzanian Shilling</SelectItem>
                  <SelectItem value="RWF">RWF — Rwandan Franc</SelectItem>
                  <SelectItem value="NGN">NGN — Nigerian Naira</SelectItem>
                  <SelectItem value="ZAR">ZAR — South African Rand</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2">
              <AlertTriangle className="h-4 w-4 text-destructive shrink-0" />
              <p className="text-sm text-destructive">{error}</p>
            </div>
          )}

          {saved && (
            <div className="flex items-center gap-2 rounded-lg border border-success/20 bg-success/5 px-3 py-2">
              <CheckCircle2 className="h-4 w-4 text-success shrink-0" />
              <p className="text-sm text-success">Farm details saved successfully.</p>
            </div>
          )}

          <Button type="submit" disabled={saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Save className="h-4 w-4 mr-1.5" />}
            Save Changes
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function DropdownMenuLabel({ children }: { children: React.ReactNode }) {
  return <p className="text-xs font-medium text-muted-foreground px-2 py-1.5">{children}</p>;
}
