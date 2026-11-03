'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  Users, Shield, ClipboardList, Settings, Plus, Loader2,
  Mail, Crown, UserCog, UserCheck, Stethoscope, Calculator,
  MoreVertical, Ban, CheckCircle2, XCircle, AlertTriangle, Copy, Link,
  Save,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { StatTile } from '@/components/ui/stat-tile';
import { EmptyState } from '@/components/ui/empty-state';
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
import { usePreferences } from '@/lib/preferences-context';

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
  FARM_OWNER: { label: 'Farm Owner', icon: Crown, color: 'text-gold-700' },
  FARM_ADMIN: { label: 'Farm Admin', icon: UserCog, color: 'text-brand-700' },
  FARM_MANAGER: { label: 'Manager', icon: UserCheck, color: 'text-info-600' },
  STAFF: { label: 'Staff', icon: Users, color: 'text-muted-foreground' },
  VETERINARIAN: { label: 'Veterinarian', icon: Stethoscope, color: 'text-leaf-600' },
  ACCOUNTANT: { label: 'Accountant', icon: Calculator, color: 'text-gold-600' },
};

const roleOptions = ['FARM_ADMIN', 'FARM_MANAGER', 'STAFF', 'VETERINARIAN', 'ACCOUNTANT'];

export default function AdminPage() {
  const { farm, isAdmin, isOwner, refreshFarms } = useFarm();
  const { user } = useAuth();
  const { t } = usePreferences();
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
      <EmptyState
        icon={Shield}
        title={t('admin.noFarm')}
        bordered={false}
        className="py-20"
      />
    );
  }

  if (!isAdmin) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-tile bg-danger-50">
          <Ban className="h-6 w-6 text-danger-600" aria-hidden />
        </div>
        <h2 className="font-display text-xl font-semibold mb-2">{t('admin.accessRestricted')}</h2>
        <p className="text-muted-foreground">{t('admin.adminOnly')}</p>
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
    <div className="mx-auto max-w-shell space-y-6">
      <PageHeader
        title={t('admin.title')}
        description={t('admin.subtitle', { farm: farm.name })}
        actions={
          <Button onClick={() => setInviteOpen(true)}>
            <Mail className="h-4 w-4 mr-1.5" aria-hidden />
            {t('admin.inviteUser')}
          </Button>
        }
      />

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label={t('admin.stat.activeUsers')} value={stats.activeUsers} icon={Users} tone="primary" />
        <StatTile label={t('admin.stat.pendingInvites')} value={stats.pendingInvites} icon={Mail} tone="accent" />
        <StatTile label={t('admin.stat.auditEntries')} value={stats.auditEntries} icon={ClipboardList} tone="info" />
        <StatTile label={t('admin.stat.totalAnimals')} value={stats.totalAnimals} icon={Shield} tone="success" />
      </div>

      <Tabs defaultValue="users">
        <TabsList>
          <TabsTrigger value="users">{t('admin.tab.users')}</TabsTrigger>
          <TabsTrigger value="permissions">{t('admin.tab.permissions')}</TabsTrigger>
          <TabsTrigger value="invitations">{t('admin.tab.invitations')}</TabsTrigger>
          <TabsTrigger value="audit">{t('admin.tab.audit')}</TabsTrigger>
          {isOwner && <TabsTrigger value="settings">{t('admin.tab.settings')}</TabsTrigger>}
        </TabsList>

        {/* Users Tab */}
        <TabsContent value="users" className="space-y-3">
          {loading ? (
            <div className="space-y-2" aria-busy="true">
              {[...Array(3)].map((_, i) => <div key={i} className="h-16 rounded-tile bg-muted animate-pulse" />)}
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
                        <RoleIcon className={cn('h-5 w-5', config.color)} aria-hidden />
                      </div>
                      <div className="min-w-0">
                        <p className="font-medium truncate">
                          {m.email}
                          {isCurrentUser && <span className="text-muted-foreground text-xs ml-2">{t('admin.you')}</span>}
                        </p>
                        <div className="flex items-center gap-2 mt-0.5">
                          <Badge variant="outline" className="text-xs">{t('admin.role.' + m.role, config.label)}</Badge>
                          <Badge
                            variant={m.status === 'ACTIVE' ? 'success' : m.status === 'SUSPENDED' ? 'danger' : 'neutral'}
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
                          <Button variant="ghost" size="icon" className="shrink-0" aria-label={t('admin.changeRole')}>
                            <MoreVertical className="h-4 w-4" aria-hidden />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuLabel>{t('admin.changeRole')}</DropdownMenuLabel>
                          {roleOptions.map((r) => (
                            <DropdownMenuItem key={r} onClick={() => handleRoleChange(m.id, r)}>
                              {t('admin.role.' + r, roleConfig[r]?.label || r)}
                            </DropdownMenuItem>
                          ))}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onClick={() => handleSuspend(m.id, m.status)}>
                            {m.status === 'ACTIVE' ? (
                              <><Ban className="h-4 w-4 mr-2" aria-hidden /> {t('admin.suspend')}</>
                            ) : (
                              <><CheckCircle2 className="h-4 w-4 mr-2" aria-hidden /> {t('admin.reactivate')}</>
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
            <EmptyState
              icon={Mail}
              title={t('admin.noInvitations')}
              description={t('admin.invitationsHint')}
              bordered={false}
              className="py-12"
            />
          ) : (
            invitations.map((inv) => (
              <Card key={inv.id} className="p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium truncate">{inv.email}</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <Badge variant="outline" className="text-xs">
                        {t('admin.role.' + inv.role, roleConfig[inv.role]?.label || inv.role)}
                      </Badge>
                      <Badge
                        variant={inv.status === 'PENDING' ? 'warning' : inv.status === 'ACCEPTED' ? 'success' : 'neutral'}
                        className="text-xs"
                      >
                        {inv.status}
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        {t('admin.invitesExpire', { date: new Date(inv.expires_at).toLocaleDateString() })}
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
                          <Copy className="h-3.5 w-3.5 mr-1" aria-hidden />
                          {t('admin.copyLink')}
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => handleCancelInvite(inv.id)}>
                          <XCircle className="h-4 w-4 mr-1" aria-hidden />
                          {t('common.cancel')}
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
            <EmptyState
              icon={ClipboardList}
              title={t('admin.noAudit')}
              description={t('admin.auditHint')}
              bordered={false}
              className="py-12"
            />
          ) : (
            auditLog.map((entry) => (
              <Card key={entry.id} className="p-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-tile bg-muted shrink-0">
                    <ClipboardList className="h-4 w-4 text-muted-foreground" aria-hidden />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="outline" className="text-xs">{entry.action}</Badge>
                      <Badge variant="secondary" className="text-xs">{entry.table_name}</Badge>
                    </div>
                    {entry.reason && (
                      <p className="text-sm text-muted-foreground mt-1">{t('admin.reason', { reason: entry.reason })}</p>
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
                  <AlertTriangle className="h-5 w-5 text-gold-700" aria-hidden />
                  {t('admin.dangerZone')}
                </CardTitle>
                <CardDescription>{t('admin.irreversible')}</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="rounded-tile border border-danger-500/25 bg-danger-50 p-4">
                  <p className="text-sm font-medium">{t('admin.transferOwnership')}</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {t('admin.transferBody')}
                  </p>
                  <p className="text-xs text-muted-foreground mt-2">
                    {t('admin.transferReauth')}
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
              <CheckCircle2 className="h-5 w-5 text-leaf-600" aria-hidden />
              {t('admin.invitationSent')}
            </DialogTitle>
            <DialogDescription>
              {inviteResult?.emailSent
                ? t('admin.invitationSentEmail')
                : t('admin.invitationShare')}
            </DialogDescription>
          </DialogHeader>
          {inviteResult && !inviteResult.emailSent && (
            <div className="space-y-3">
              {inviteResult.emailError && (
                <div className="flex items-start gap-2 rounded-tile border border-danger-500/25 bg-danger-50 px-3 py-2">
                  <AlertTriangle className="h-4 w-4 text-danger-600 shrink-0 mt-0.5" aria-hidden />
                  <div>
                    <p className="text-sm font-medium text-danger-700">{t('admin.emailFailed')}</p>
                    <p className="text-xs text-muted-foreground mt-1">{inviteResult.emailError}</p>
                    <p className="text-xs text-muted-foreground mt-1">{t('admin.emailFailedHint')}</p>
                  </div>
                </div>
              )}
              <div className="flex items-center gap-2 rounded-tile border border-border bg-muted/50 p-3">
                <Link className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden />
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
                  <Copy className="h-3.5 w-3.5 mr-1" aria-hidden />
                  {t('admin.copy')}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                {inviteResult.emailError
                  ? t('admin.linkFallbackError')
                  : t('admin.linkFallbackNoEmail')}
              </p>
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setInviteResult(null)}>{t('admin.done')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Invite Dialog */}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('admin.inviteUser')}</DialogTitle>
            <DialogDescription>
              {t('admin.inviteDesc', { farm: farm.name })}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleInvite} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="invite-email">{t('admin.field.email')}</Label>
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
              <Label htmlFor="invite-role">{t('admin.field.role')}</Label>
              <Select value={inviteRole} onValueChange={setInviteRole}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {roleOptions.map((r) => (
                    <SelectItem key={r} value={r}>{t('admin.role.' + r, roleConfig[r]?.label || r)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {inviteRole === 'FARM_ADMIN' && t('admin.roleDesc.FARM_ADMIN')}
                {inviteRole === 'FARM_MANAGER' && t('admin.roleDesc.FARM_MANAGER')}
                {inviteRole === 'STAFF' && t('admin.roleDesc.STAFF')}
                {inviteRole === 'VETERINARIAN' && t('admin.roleDesc.VETERINARIAN')}
                {inviteRole === 'ACCOUNTANT' && t('admin.roleDesc.ACCOUNTANT')}
              </p>
            </div>
            {inviteError && <p className="text-sm text-danger-700 bg-danger-50 border border-danger-500/25 rounded-tile px-3 py-2" role="alert">{inviteError}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setInviteOpen(false)}>{t('common.cancel')}</Button>
              <Button type="submit" disabled={inviteLoading}>
                {inviteLoading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : t('admin.sendInvitation')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PermissionsMatrix() {
  const { t } = usePreferences();
  const roles = ['FARM_OWNER', 'FARM_ADMIN', 'FARM_MANAGER', 'STAFF', 'VETERINARIAN', 'ACCOUNTANT'];
  const permissions = [
    { label: 'admin.perm.viewHerd', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: true, STAFF: true, VETERINARIAN: true, ACCOUNTANT: false } },
    { label: 'admin.perm.addEditAnimals', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: true, STAFF: true, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'admin.perm.updateStatus', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: true, STAFF: false, VETERINARIAN: true, ACCOUNTANT: false } },
    { label: 'admin.perm.deleteAnimals', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'admin.perm.recordMilk', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: true, STAFF: true, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'admin.perm.health', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: true, STAFF: true, VETERINARIAN: true, ACCOUNTANT: false } },
    { label: 'admin.perm.breeding', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: true, STAFF: true, VETERINARIAN: true, ACCOUNTANT: false } },
    { label: 'admin.perm.finance', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: true } },
    { label: 'admin.perm.viewReports', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: true, STAFF: false, VETERINARIAN: false, ACCOUNTANT: true } },
    { label: 'admin.perm.inviteUsers', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'admin.perm.changeRoles', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'admin.perm.dataQuality', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'admin.perm.viewAudit', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'admin.perm.farmSettings', roles: { FARM_OWNER: true, FARM_ADMIN: false, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'admin.perm.transferOwnership', roles: { FARM_OWNER: true, FARM_ADMIN: false, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'admin.perm.aiInsights', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: true, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
  ];

  const marketplacePermissions = [
    { label: 'admin.perm.mpView', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: true, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'admin.perm.mpOrders', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: true, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'admin.perm.mpListings', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'admin.perm.mpSuppliers', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'admin.perm.mpDeliveries', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: true, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'admin.perm.mpReports', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: true } },
    { label: 'admin.perm.mpAdmin', roles: { FARM_OWNER: false, FARM_ADMIN: false, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
  ];

  const insurancePermissions = [
    { label: 'admin.perm.insView', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: true, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'admin.perm.insApplications', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'admin.perm.insDocuments', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'admin.perm.insQuotes', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'admin.perm.insPolicies', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'admin.perm.insClaims', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
    { label: 'admin.perm.insReports', roles: { FARM_OWNER: true, FARM_ADMIN: true, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: true } },
    { label: 'admin.perm.insAdmin', roles: { FARM_OWNER: false, FARM_ADMIN: false, FARM_MANAGER: false, STAFF: false, VETERINARIAN: false, ACCOUNTANT: false } },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Shield className="h-5 w-5 text-brand-700" aria-hidden />
          {t('admin.perm.title')}
        </CardTitle>
        <CardDescription>{t('admin.perm.subtitle')}</CardDescription>
      </CardHeader>
      <CardContent>
        <p className="mb-4 text-sm font-medium text-muted-foreground">{t('admin.perm.groupFarm')}</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className="text-left px-3 py-2.5 font-medium text-muted-foreground sticky left-0 bg-card">{t('admin.perm.permission')}</th>
                {roles.map((r) => {
                  const config = roleConfig[r];
                  const Icon = config.icon;
                  return (
                    <th key={r} className="px-3 py-2.5 text-center min-w-[80px]">
                      <div className="flex flex-col items-center gap-1">
                        <Icon className={cn('h-4 w-4', config.color)} aria-hidden />
                        <span className="text-xs font-medium">{t('admin.role.' + r, config.label)}</span>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {permissions.map((perm, i) => (
                <tr key={i} className="border-b border-border/50 hover:bg-muted/30">
                  <td className="px-3 py-2.5 text-left sticky left-0 bg-card">{t(perm.label)}</td>
                  {roles.map((r) => (
                    <td key={r} className="px-3 py-2.5 text-center">
                      {perm.roles[r as keyof typeof perm.roles] ? (
                        <CheckCircle2 className="h-4 w-4 text-leaf-600 mx-auto" aria-hidden />
                      ) : (
                        <XCircle className="h-4 w-4 text-muted-foreground/40 mx-auto" aria-hidden />
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="mb-4 mt-6 text-sm font-medium text-muted-foreground">{t('admin.perm.groupMarketplace')}</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className="text-left px-3 py-2.5 font-medium text-muted-foreground sticky left-0 bg-card">{t('admin.perm.permission')}</th>
                {roles.map((r) => {
                  const config = roleConfig[r];
                  const Icon = config.icon;
                  return (
                    <th key={r} className="px-3 py-2.5 text-center min-w-[80px]">
                      <div className="flex flex-col items-center gap-1">
                        <Icon className={cn('h-4 w-4', config.color)} aria-hidden />
                        <span className="text-xs font-medium">{t('admin.role.' + r, config.label)}</span>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {marketplacePermissions.map((perm, i) => (
                <tr key={i} className="border-b border-border/50 hover:bg-muted/30">
                  <td className="px-3 py-2.5 text-left sticky left-0 bg-card">{t(perm.label)}</td>
                  {roles.map((r) => (
                    <td key={r} className="px-3 py-2.5 text-center">
                      {perm.roles[r as keyof typeof perm.roles] ? (
                        <CheckCircle2 className="h-4 w-4 text-leaf-600 mx-auto" aria-hidden />
                      ) : (
                        <XCircle className="h-4 w-4 text-muted-foreground/40 mx-auto" aria-hidden />
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">{t('admin.perm.mpAdminHint')}</p>

        <p className="mb-4 mt-6 text-sm font-medium text-muted-foreground">{t('admin.perm.groupInsurance')}</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className="text-left px-3 py-2.5 font-medium text-muted-foreground sticky left-0 bg-card">{t('admin.perm.permission')}</th>
                {roles.map((r) => {
                  const config = roleConfig[r];
                  const Icon = config.icon;
                  return (
                    <th key={r} className="px-3 py-2.5 text-center min-w-[80px]">
                      <div className="flex flex-col items-center gap-1">
                        <Icon className={cn('h-4 w-4', config.color)} aria-hidden />
                        <span className="text-xs font-medium">{t('admin.role.' + r, config.label)}</span>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {insurancePermissions.map((perm, i) => (
                <tr key={i} className="border-b border-border/50 hover:bg-muted/30">
                  <td className="px-3 py-2.5 text-left sticky left-0 bg-card">{t(perm.label)}</td>
                  {roles.map((r) => (
                    <td key={r} className="px-3 py-2.5 text-center">
                      {perm.roles[r as keyof typeof perm.roles] ? (
                        <CheckCircle2 className="h-4 w-4 text-leaf-600 mx-auto" aria-hidden />
                      ) : (
                        <XCircle className="h-4 w-4 text-muted-foreground/40 mx-auto" aria-hidden />
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">{t('admin.perm.insAdminHint')}</p>
      </CardContent>
    </Card>
  );
}

function FarmSettingsCard({ farm, onSaved }: { farm: { id: string; name: string; location: string; country: string; currency: string }; onSaved: () => Promise<void> }) {
  const { t } = usePreferences();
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
          <Settings className="h-5 w-5 text-brand-700" aria-hidden />
          {t('admin.farmDetails')}
        </CardTitle>
        <CardDescription>{t('admin.farmDetailsHint')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="farm-name">{t('admin.field.farmName')}</Label>
              <Input
                id="farm-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Green Pastures Farm"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="farm-location">{t('admin.field.location')}</Label>
              <Input
                id="farm-location"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Nakuru, Kenya"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="farm-country">{t('admin.field.country')}</Label>
              <Input
                id="farm-country"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="Kenya"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="farm-currency">{t('admin.field.currency')}</Label>
              <Select value={currency} onValueChange={setCurrency}>
                <SelectTrigger id="farm-currency"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="KES">{t('admin.currency.KES')}</SelectItem>
                  <SelectItem value="USD">{t('admin.currency.USD')}</SelectItem>
                  <SelectItem value="EUR">{t('admin.currency.EUR')}</SelectItem>
                  <SelectItem value="GBP">{t('admin.currency.GBP')}</SelectItem>
                  <SelectItem value="UGX">{t('admin.currency.UGX')}</SelectItem>
                  <SelectItem value="TZS">{t('admin.currency.TZS')}</SelectItem>
                  <SelectItem value="RWF">{t('admin.currency.RWF')}</SelectItem>
                  <SelectItem value="NGN">{t('admin.currency.NGN')}</SelectItem>
                  <SelectItem value="ZAR">{t('admin.currency.ZAR')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-tile border border-danger-500/25 bg-danger-50 px-3 py-2" role="alert">
              <AlertTriangle className="h-4 w-4 text-danger-600 shrink-0" aria-hidden />
              <p className="text-sm text-danger-700">{error}</p>
            </div>
          )}

          {saved && (
            <div className="flex items-center gap-2 rounded-tile border border-leaf-200 bg-leaf-50 px-3 py-2" role="status">
              <CheckCircle2 className="h-4 w-4 text-leaf-600 shrink-0" aria-hidden />
              <p className="text-sm text-leaf-700">{t('admin.savedSuccess')}</p>
            </div>
          )}

          <Button type="submit" disabled={saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" aria-hidden /> : <Save className="h-4 w-4 mr-1.5" aria-hidden />}
            {t('admin.saveChanges')}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function DropdownMenuLabel({ children }: { children: React.ReactNode }) {
  return <p className="text-xs font-medium text-muted-foreground px-2 py-1.5">{children}</p>;
}
