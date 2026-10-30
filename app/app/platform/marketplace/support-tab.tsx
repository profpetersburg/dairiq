'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Loader2, AlertTriangle, Clock, CheckCircle2, MessageSquare,
  UserCog, Sparkles, ArrowLeftRight, Filter,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { EmptyState } from '@/components/ui/empty-state';
import { usePreferences } from '@/lib/preferences-context';
import {
  fetchSupportQueue, fetchSupportAvailability, supportPriorityTone, supportQueueTone,
  formatAge, SUPPORT_PRIORITIES, SUPPORT_QUEUE_STATES,
  type SupportAvailability, type SupportQueueRow, type SupportPriority,
  type SupportQueueState, type SupportRequesterRole,
} from '@/lib/support';
import { formatDate } from '@/lib/marketplace';
import { cn } from '@/lib/utils';
import SupportTicketDrawer from './support-ticket-drawer';

const POLL_MS = 8000;

const ROLES: SupportRequesterRole[] = ['FARM', 'SUPPLIER', 'DRIVER', 'VISITOR', 'OTHER'];

/**
 * The support inbox. Tickets the assistant escalated come first, because those are
 * the people waiting on a decision only DairiQ can make. Every ticket carries the
 * assistant's handover note, why it escalated, and what was already tried, so a
 * colleague picks up the context instead of asking the person to start again.
 */
export default function MarketplaceSupportTab() {
  const { t } = usePreferences();

  const [rows, setRows] = useState<SupportQueueRow[]>([]);
  const [availability, setAvailability] = useState<SupportAvailability | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const [stateFilter, setStateFilter] = useState<'ALL' | SupportQueueState | 'UNASSIGNED'>('ALL');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | SupportPriority>('ALL');
  const [roleFilter, setRoleFilter] = useState<'ALL' | SupportRequesterRole>('ALL');
  const [scope, setScope] = useState<'ACTIVE' | 'ALL' | 'CLOSED'>('ACTIVE');

  const load = useCallback(async () => {
    try {
      const [queue, status] = await Promise.all([
        fetchSupportQueue(scope),
        fetchSupportAvailability().catch(() => null),
      ]);
      setRows(queue);
      if (status) setAvailability(status);
      setFailed(false);
    } catch {
      setFailed(true);
    }
    setLoading(false);
  }, [scope]);

  useEffect(() => {
    load();
    const interval = setInterval(load, POLL_MS);
    return () => clearInterval(interval);
  }, [load]);

  const filtered = useMemo(
    () =>
      rows.filter((r) => {
        if (stateFilter === 'UNASSIGNED' && r.assigned_admin_user_id) return false;
        if (stateFilter !== 'ALL' && stateFilter !== 'UNASSIGNED' && r.queue_state !== stateFilter) {
          return false;
        }
        if (priorityFilter !== 'ALL' && r.priority !== priorityFilter) return false;
        if (roleFilter !== 'ALL' && r.requester_role !== roleFilter) return false;
        return true;
      }),
    [rows, stateFilter, priorityFilter, roleFilter]
  );

  const waitingCount = rows.filter((r) => r.queue_state === 'AWAITING_ASSIGNMENT').length;
  const unassignedCount = rows.filter(
    (r) => !r.assigned_admin_user_id && r.queue_state !== 'OPEN'
  ).length;
  const criticalCount = rows.filter((r) => r.priority === 'CRITICAL').length;
  const teamOnline = availability?.team_online ?? false;
  const awaitingOutOfHours = rows.filter(
    (r) => r.queue_state === 'AWAITING_ASSIGNMENT' && !teamOnline
  ).length;

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-3">
          <div>
            <CardTitle className="text-base">{t('mp.support.inbox.title')}</CardTitle>
            <p className="mt-0.5 text-xs text-muted-foreground">{t('mp.support.inbox.subtitle')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {criticalCount > 0 && (
              <Badge variant="outline" className="border-danger-500/30 bg-danger-50 text-danger-700 text-xs">
                {t('mp.support.inbox.criticalCount', { count: String(criticalCount) })}
              </Badge>
            )}
            {waitingCount > 0 && (
              <Badge variant="outline" className="border-gold-500/30 bg-gold-50 text-gold-700 text-xs">
                {t('mp.support.inbox.waitingCount', { count: String(waitingCount) })}
              </Badge>
            )}
            <Badge variant="outline" className="text-xs">
              {t('mp.support.inbox.unassignedCount', { count: String(unassignedCount) })}
            </Badge>
            {availability && (
              <Badge
                variant="outline"
                className={cn(
                  'text-xs',
                  teamOnline
                    ? 'border-leaf-200 bg-leaf-50 text-leaf-700'
                    : 'border-border bg-muted text-muted-foreground'
                )}
              >
                {t('mp.support.inbox.youAre', {
                  state: teamOnline
                    ? t('mp.support.hours.currentlyOnline')
                    : t('mp.support.hours.currentlyOffline'),
                })}
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="grid gap-3 border-t border-border pt-4 sm:grid-cols-4">
          <div className="space-y-1">
            <Label className="text-xs">{t('mp.support.inbox.filterScope')}</Label>
            <Select value={scope} onValueChange={(v) => setScope(v as typeof scope)}>
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ACTIVE">{t('mp.support.inbox.scopeActive')}</SelectItem>
                <SelectItem value="ALL">{t('mp.support.inbox.scopeAll')}</SelectItem>
                <SelectItem value="CLOSED">{t('mp.support.inbox.scopeClosed')}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="flex items-center gap-1.5 text-xs">
              <Filter className="h-3 w-3" aria-hidden />
              {t('mp.support.inbox.filterState')}
            </Label>
            <Select value={stateFilter} onValueChange={(v) => setStateFilter(v as typeof stateFilter)}>
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">{t('mp.support.inbox.allStates')}</SelectItem>
                <SelectItem value="UNASSIGNED">{t('mp.support.inbox.filterUnassigned')}</SelectItem>
                {SUPPORT_QUEUE_STATES.map((s) => (
                  <SelectItem key={s} value={s}>{t(`mp.support.queue.${s}`)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">{t('mp.support.inbox.filterPriority')}</Label>
            <Select
              value={priorityFilter}
              onValueChange={(v) => setPriorityFilter(v as typeof priorityFilter)}
            >
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">{t('mp.support.inbox.allPriorities')}</SelectItem>
                {SUPPORT_PRIORITIES.map((p) => (
                  <SelectItem key={p} value={p}>{t(`mp.support.priority.${p}`)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">{t('mp.support.inbox.filterRole')}</Label>
            <Select value={roleFilter} onValueChange={(v) => setRoleFilter(v as typeof roleFilter)}>
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">{t('mp.support.inbox.allRoles')}</SelectItem>
                {ROLES.map((r) => (
                  <SelectItem key={r} value={r}>{t(`mp.support.role.${r}`)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {awaitingOutOfHours > 0 && (
        <Card className="border-gold-500/30 bg-gold-50">
          <CardContent className="flex items-start gap-3 p-4">
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-gold-700" aria-hidden />
            <p className="text-sm text-gold-800">
              {t('mp.support.inbox.outOfHoursNote', { count: String(awaitingOutOfHours) })}
            </p>
          </CardContent>
        </Card>
      )}

      {failed && (
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" aria-hidden />
            <p className="flex-1 text-sm text-destructive">{t('mp.support.inbox.loadFailed')}</p>
            <Button size="sm" variant="outline" onClick={load}>{t('mp.retry')}</Button>
          </CardContent>
        </Card>
      )}

      {!failed && rows.length === 0 && (
        <EmptyState
          icon={CheckCircle2}
          title={t('mp.support.inbox.empty')}
          description={t('mp.support.inbox.emptyHint')}
          bordered={false}
          className="py-14"
        />
      )}

      {!failed && rows.length > 0 && filtered.length === 0 && (
        <EmptyState
          icon={Filter}
          title={t('mp.support.inbox.noMatch')}
          description={t('mp.support.inbox.noMatchHint')}
          bordered={false}
          className="py-14"
        />
      )}

      <div className="space-y-3">
        {filtered.map((row) => (
          <Card
            key={row.id}
            className={cn(
              'transition-colors',
              row.priority === 'CRITICAL' && 'border-danger-500/40',
              row.priority !== 'CRITICAL' && row.queue_state === 'AWAITING_ASSIGNMENT' && 'border-gold-500/30'
            )}
          >
            <CardContent className="space-y-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                      {row.ticket_number ?? t('mp.support.my.unticketed')}
                    </span>
                    <p className="text-sm font-semibold">
                      {row.requester_name || t('mp.disputes.unknownParty')}
                    </p>
                    <Badge variant="outline" className="text-xs">
                      {t(`mp.support.role.${row.requester_role}`)}
                    </Badge>
                    {row.source === 'LANDING' && (
                      <Badge
                        variant="outline"
                        className="border-brand-200 bg-brand-50 text-xs text-brand-700"
                      >
                        {t('mp.support.inbox.landing')}
                      </Badge>
                    )}
                    <Badge variant="outline" className={cn('text-xs', supportQueueTone(row.queue_state))}>
                      {t(`mp.support.queue.${row.queue_state}`)}
                    </Badge>
                    <Badge variant="outline" className={cn('text-xs', supportPriorityTone(row.priority))}>
                      {t(`mp.support.priority.${row.priority}`)}
                    </Badge>
                    {row.category && (
                      <Badge variant="outline" className="text-xs">
                        {t(`mp.support.cat.${row.category}`)}
                      </Badge>
                    )}
                  </div>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" aria-hidden />
                      {t('mp.support.inbox.age', { age: formatAge(row.age_minutes) })}
                    </span>
                    <span className="flex items-center gap-1">
                      <MessageSquare className="h-3 w-3" aria-hidden />
                      {t('mp.support.inbox.messageCount', { count: String(row.message_count) })}
                    </span>
                    <span className="flex items-center gap-1">
                      <UserCog className="h-3 w-3" aria-hidden />
                      {row.assigned_admin_name ?? t('mp.support.inbox.unassigned')}
                    </span>
                    <span>{formatDate(row.last_message_at)}</span>
                  </p>
                  {row.requester_user_id === null &&
                    (row.requester_email || row.requester_phone) && (
                      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        {row.requester_email && <span>{row.requester_email}</span>}
                        {row.requester_phone && <span>{row.requester_phone}</span>}
                      </p>
                    )}
                </div>
                <Button size="sm" variant="outline" onClick={() => setOpenId(row.id)}>
                  {t('mp.support.inbox.open')}
                </Button>
              </div>

              {row.escalated_reason && (
                <div className="rounded-tile border border-gold-500/30 bg-gold-50 px-3 py-2">
                  <p className="flex items-center gap-1.5 text-xs font-medium text-gold-800">
                    <ArrowLeftRight className="h-3 w-3" aria-hidden />
                    {t('mp.support.inbox.escalatedReason')}
                  </p>
                  <p className="mt-0.5 text-sm text-gold-900">{row.escalated_reason}</p>
                </div>
              )}

              {row.ai_summary && (
                <div className="rounded-tile border border-brand-200 bg-brand-50 px-3 py-2">
                  <p className="flex items-center gap-1.5 text-xs font-medium text-brand-800">
                    <Sparkles className="h-3 w-3" aria-hidden />
                    {t('mp.support.inbox.summary')}
                  </p>
                  <p className="mt-0.5 text-sm text-brand-900">{row.ai_summary}</p>
                </div>
              )}

              {row.last_message_preview && (
                <p className="truncate text-sm text-muted-foreground">{row.last_message_preview}</p>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      {openId && (
        <SupportTicketDrawer
          ticketId={openId}
          onClose={() => setOpenId(null)}
          onChanged={load}
        />
      )}
    </div>
  );
}
