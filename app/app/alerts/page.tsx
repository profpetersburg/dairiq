'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  Bell, Send, Loader2, CheckCircle2, AlertTriangle, Mail,
  Users, ChevronDown, ChevronRight,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { supabase } from '@/lib/supabase';
import { useFarm } from '@/lib/farm-context';
import { useAuth } from '@/lib/auth-context';
import { cn } from '@/lib/utils';
import { sendFarmAlert, type AlertType } from '@/lib/alerts';
import { usePreferences } from '@/lib/preferences-context';

const ALERT_TYPES: { type: AlertType; label: string; description: string; icon: typeof Bell }[] = [
  { type: 'low_feed', label: 'alerts.type.low_feed.label', description: 'alerts.type.low_feed.description', icon: Bell },
  { type: 'pregnancy_confirmed', label: 'alerts.type.pregnancy_confirmed.label', description: 'alerts.type.pregnancy_confirmed.description', icon: Bell },
  { type: 'calving_recorded', label: 'alerts.type.calving_recorded.label', description: 'alerts.type.calving_recorded.description', icon: Bell },
  { type: 'expected_calving_near', label: 'alerts.type.expected_calving_near.label', description: 'alerts.type.expected_calving_near.description', icon: Bell },
  { type: 'health_treatment', label: 'alerts.type.health_treatment.label', description: 'alerts.type.health_treatment.description', icon: Bell },
  { type: 'low_milk_production', label: 'alerts.type.low_milk_production.label', description: 'alerts.type.low_milk_production.description', icon: Bell },
  { type: 'animal_status_change', label: 'alerts.type.animal_status_change.label', description: 'alerts.type.animal_status_change.description', icon: Bell },
];

type Member = {
  user_id: string;
  role: string;
  status: string;
  email?: string;
};

type RecipientState = Record<string, Record<string, boolean>>;
// recipientState[alertType][userId] = enabled

export default function AlertsPage() {
  const { t } = usePreferences();
  const { farm, isAdmin } = useFarm();
  const { user } = useAuth();
  const [prefs, setPrefs] = useState<Record<string, boolean>>({});
  const [members, setMembers] = useState<Member[]>([]);
  const [recipients, setRecipients] = useState<RecipientState>({});
  const [recipientsConfigured, setRecipientsConfigured] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [recentAlerts, setRecentAlerts] = useState<{ id: string; alert_type: string; subject: string; status: string; created_at: string }[]>([]);
  const [testLoading, setTestLoading] = useState(false);
  const [testResult, setTestResult] = useState<{ sent: boolean; error?: string } | null>(null);
  const [expandedAlert, setExpandedAlert] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    if (!farm) return;
    try {
      const [prefsRes, logRes, membersRes] = await Promise.all([
        supabase.from('alert_preferences').select('alert_type, enabled').eq('farm_id', farm.id),
        supabase.from('alert_log').select('id, alert_type, subject, status, created_at').eq('farm_id', farm.id).order('created_at', { ascending: false }).limit(10),
        supabase.from('farm_memberships').select('user_id, role, status').eq('farm_id', farm.id).eq('status', 'ACTIVE').order('created_at', { ascending: true }),
      ]);

      // Preferences
      const prefMap: Record<string, boolean> = {};
      (prefsRes.data || []).forEach((p) => { prefMap[p.alert_type] = p.enabled; });
      ALERT_TYPES.forEach((a) => { if (!(a.type in prefMap)) prefMap[a.type] = true; });
      setPrefs(prefMap);

      // Members + emails
      const memberList = (membersRes.data || []) as Member[];
      const userIds = memberList.map((m) => m.user_id);
      if (user && !userIds.includes(user.id)) userIds.push(user.id);
      let emailMap: Record<string, string> = {};
      if (userIds.length > 0) {
        const { data: emails } = await supabase.rpc('get_user_emails', { p_user_ids: userIds });
        if (emails) {
          emailMap = Object.fromEntries(emails.map((e: any) => [e.user_id, e.email]));
        }
      }
      const enriched = memberList.map((m) => ({
        ...m,
        email: emailMap[m.user_id] || (m.user_id === user?.id ? user?.email : `User ${m.user_id.slice(0, 8)}`),
      }));
      setMembers(enriched);

      // Recipients
      const { data: recipRows } = await supabase
        .from('alert_recipients')
        .select('user_id, alert_type, enabled')
        .eq('farm_id', farm.id);

      const recipMap: RecipientState = {};
      const configuredMap: Record<string, boolean> = {};
      (recipRows || []).forEach((r) => {
        if (!recipMap[r.alert_type]) recipMap[r.alert_type] = {};
        recipMap[r.alert_type][r.user_id] = r.enabled;
        configuredMap[r.alert_type] = true;
      });
      setRecipients(recipMap);
      setRecipientsConfigured(configuredMap);

      setRecentAlerts((logRes.data || []) as any);
    } catch (e) {
      const map: Record<string, boolean> = {};
      ALERT_TYPES.forEach((a) => { map[a.type] = true; });
      setPrefs(map);
    }
    setLoading(false);
  }, [farm, user]);

  useEffect(() => { fetchAll().catch(() => setLoading(false)); }, [fetchAll]);

  if (!farm) {
    return (
      <EmptyState icon={Bell} title={t('alerts.noFarm')} bordered={false} className="py-20" />
    );
  }

  if (!isAdmin) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-danger-50">
          <AlertTriangle className="h-6 w-6 text-danger-600" aria-hidden />
        </span>
        <h2 className="font-display text-xl font-semibold mb-2">{t('alerts.accessRestricted')}</h2>
        <p className="text-muted-foreground">{t('alerts.accessBody')}</p>
      </div>
    );
  }

  const handleTogglePref = async (alertType: string, enabled: boolean) => {
    setSaving(alertType);
    const existing = prefs[alertType] !== undefined;
    let error;
    if (existing) {
      ({ error } = await supabase
        .from('alert_preferences')
        .update({ enabled, updated_at: new Date().toISOString() })
        .eq('farm_id', farm.id)
        .eq('alert_type', alertType));
    } else {
      ({ error } = await supabase
        .from('alert_preferences')
        .insert({ farm_id: farm.id, alert_type: alertType, enabled }));
    }
    if (!error) {
      setPrefs((prev) => ({ ...prev, [alertType]: enabled }));
    }
    setSaving(null);
  };

  const handleToggleRecipient = async (alertType: string, userId: string, enabled: boolean) => {
    const key = `${alertType}:${userId}`;
    setSaving(key);
    const existing = recipients[alertType]?.[userId] !== undefined;
    let error;
    if (existing) {
      ({ error } = await supabase
        .from('alert_recipients')
        .update({ enabled, updated_at: new Date().toISOString() })
        .eq('farm_id', farm.id)
        .eq('alert_type', alertType)
        .eq('user_id', userId));
    } else {
      ({ error } = await supabase
        .from('alert_recipients')
        .insert({ farm_id: farm.id, alert_type: alertType, user_id: userId, enabled }));
    }
    if (!error) {
      setRecipients((prev) => ({
        ...prev,
        [alertType]: { ...(prev[alertType] || {}), [userId]: enabled },
      }));
      setRecipientsConfigured((prev) => ({ ...prev, [alertType]: true }));
    }
    setSaving(null);
  };

  const handleSetAllRecipients = async (alertType: string, enabled: boolean) => {
    setSaving(`${alertType}:all`);
    const updates = members.map((m) =>
      supabase
        .from('alert_recipients')
        .upsert(
          { farm_id: farm.id, alert_type: alertType, user_id: m.user_id, enabled },
          { onConflict: 'farm_id,user_id,alert_type' }
        )
    );
    await Promise.all(updates);
    setRecipients((prev) => {
      const next = { ...prev };
      const map: Record<string, boolean> = {};
      members.forEach((m) => { map[m.user_id] = enabled; });
      next[alertType] = map;
      return next;
    });
    setRecipientsConfigured((prev) => ({ ...prev, [alertType]: true }));
    setSaving(null);
  };

  const handleTestAlert = async () => {
    setTestLoading(true);
    setTestResult(null);
    try {
      const result = await sendFarmAlert(
        farm.id,
        'animal_status_change',
        'Test Alert',
        'This is a test alert from DairiQ. If you received this email, your alert system is working correctly.',
      );
      setTestResult({ sent: result.emailSent, error: result.error });
    } catch (e: any) {
      setTestResult({ sent: false, error: e?.message || 'Failed to send test alert' });
    }
    setTestLoading(false);
    try {
      const logRes = await supabase.from('alert_log').select('id, alert_type, subject, status, created_at').eq('farm_id', farm.id).order('created_at', { ascending: false }).limit(10);
      setRecentAlerts((logRes.data || []) as any);
    } catch (e) {
      // ignore refresh error
    }
  };

  const getRecipientCount = (alertType: string): number => {
    if (!recipientsConfigured[alertType]) return members.length;
    const map = recipients[alertType] || {};
    return Object.values(map).filter(Boolean).length;
  };

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      <PageHeader
        title={t('alerts.title')}
        description={t('alerts.subtitle', { farm: farm.name })}
      />

      {loading ? (
        <div className="space-y-3" aria-busy="true">
          {[...Array(4)].map((_, i) => <div key={i} className="h-20 rounded-tile bg-muted animate-pulse" />)}
        </div>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Bell className="h-5 w-5 text-primary" aria-hidden />
                {t('alerts.prefTitle')}
              </CardTitle>
              <CardDescription>
                {t('alerts.prefDesc')}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {ALERT_TYPES.map((a) => {
                const isExpanded = expandedAlert === a.type;
                const recipCount = getRecipientCount(a.type);
                const isConfigured = recipientsConfigured[a.type];
                return (
                  <div key={a.type} className="rounded-tile border border-border">
                    <div className="flex items-center justify-between gap-3 p-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 shrink-0">
                          <a.icon className="h-4 w-4 text-brand-700" aria-hidden />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium">{t(a.label)}</p>
                          <p className="text-xs text-muted-foreground">{t(a.description)}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {prefs[a.type] && (
                          <button
                            onClick={() => setExpandedAlert(isExpanded ? null : a.type)}
                            aria-expanded={isExpanded}
                            className="flex min-h-touch items-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                          >
                            <Users className="h-3.5 w-3.5" aria-hidden />
                            <span>{isConfigured ? (recipCount === 1 ? t('alerts.recipientsCountOne', { count: recipCount }) : t('alerts.recipientsCountMany', { count: recipCount })) : t('alerts.allMembers')}</span>
                            {isExpanded ? <ChevronDown className="h-3.5 w-3.5" aria-hidden /> : <ChevronRight className="h-3.5 w-3.5" aria-hidden />}
                          </button>
                        )}
                        <Switch
                          checked={prefs[a.type] ?? true}
                          disabled={saving === a.type}
                          onCheckedChange={(checked) => handleTogglePref(a.type, checked)}
                        />
                      </div>
                    </div>

                    {isExpanded && prefs[a.type] && (
                      <div className="border-t border-border px-3 pb-3 pt-2 space-y-2">
                        <div className="flex items-center justify-between">
                          <p className="text-xs font-medium text-muted-foreground">
                            {t('alerts.recipientsTitle')} {!isConfigured && t('alerts.recipientsDefault')}
                          </p>
                          <div className="flex gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 text-xs"
                              onClick={() => handleSetAllRecipients(a.type, true)}
                              disabled={saving === `${a.type}:all`}
                            >
                              {t('alerts.enableAll')}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 text-xs"
                              onClick={() => handleSetAllRecipients(a.type, false)}
                              disabled={saving === `${a.type}:all`}
                            >
                              {t('alerts.disableAll')}
                            </Button>
                          </div>
                        </div>
                        {members.map((m) => {
                          const isEnabled = isConfigured
                            ? recipients[a.type]?.[m.user_id] ?? false
                            : true;
                          return (
                            <div key={m.user_id} className="flex items-center justify-between rounded-md border border-border/50 px-3 py-2">
                              <div className="min-w-0">
                                <p className="text-sm truncate">
                                  {m.email}
                                  {m.user_id === user?.id && <span className="text-muted-foreground text-xs ml-2">{t('alerts.you')}</span>}
                                </p>
                                <p className="text-xs text-muted-foreground">{m.role}</p>
                              </div>
                              <Switch
                                checked={isEnabled}
                                disabled={saving === `${a.type}:${m.user_id}`}
                                onCheckedChange={(checked) => handleToggleRecipient(a.type, m.user_id, checked)}
                              />
                            </div>
                          );
                        })}
                        {members.length === 0 && (
                          <p className="text-xs text-muted-foreground text-center py-2">{t('alerts.noMembers')}</p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="pt-3 border-t border-border flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium">{t('alerts.sendTestTitle')}</p>
                  <p className="text-xs text-muted-foreground">{t('alerts.sendTestDesc')}</p>
                </div>
                <Button variant="outline" size="sm" onClick={handleTestAlert} disabled={testLoading}>
                  {testLoading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4 mr-1.5" aria-hidden />}
                  {t('alerts.sendTest')}
                </Button>
              </div>

              {testResult && (
                <div
                  role="status"
                  className={cn(
                    'flex items-center gap-2 rounded-tile border px-3 py-2',
                    testResult.sent
                      ? 'border-leaf-200 bg-leaf-50'
                      : 'border-danger-500/25 bg-danger-50',
                  )}
                >
                  {testResult.sent ? (
                    <CheckCircle2 className="h-4 w-4 text-leaf-600 shrink-0" aria-hidden />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-danger-600 shrink-0" aria-hidden />
                  )}
                  <p className={cn('text-sm', testResult.sent ? 'text-leaf-700' : 'text-danger-700')}>
                    {testResult.sent
                      ? t('alerts.testSent')
                      : testResult.error
                        ? t('alerts.testFailed', { error: testResult.error })
                        : t('alerts.testNotConfigured')}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          {recentAlerts.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Mail className="h-5 w-5 text-primary" aria-hidden />
                  {t('alerts.historyTitle')}
                </CardTitle>
                <CardDescription>{t('alerts.historyDesc')}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {recentAlerts.map((a) => (
                  <div key={a.id} className="flex items-center justify-between rounded-lg border border-border p-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{a.subject}</p>
                      <p className="text-xs text-muted-foreground">
                        {new Date(a.created_at).toLocaleString()}
                      </p>
                    </div>
                    <Badge
                      variant={a.status === 'sent' ? 'success' : a.status === 'failed' ? 'danger' : 'neutral'}
                      className="text-xs shrink-0 ml-2"
                    >
                      {a.status}
                    </Badge>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
