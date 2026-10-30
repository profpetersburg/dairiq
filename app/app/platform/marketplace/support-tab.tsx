'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Loader2, AlertTriangle, Headset, Sparkles, Send, CheckCircle2,
  MessageSquare, Clock, UserCog, ShieldCheck,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { EmptyState } from '@/components/ui/empty-state';
import { toast } from 'sonner';
import { usePreferences } from '@/lib/preferences-context';
import {
  fetchSupportQueue, fetchSupportMessages, adminReplySupport,
  adminTakeoverSupport, adminResolveSupport, supportStatusTone,
  fetchSupportAvailability,
  type SupportAvailability, type SupportQueueRow, type SupportMessage,
  type SupportConversationStatus,
} from '@/lib/support';
import { formatDate } from '@/lib/marketplace';
import { cn } from '@/lib/utils';

const POLL_MS = 8000;

const STATUS_KEY: Record<SupportConversationStatus, string> = {
  AI: 'mp.support.status.AI',
  WAITING_HUMAN: 'mp.support.status.WAITING_HUMAN',
  HUMAN: 'mp.support.status.HUMAN',
  RESOLVED: 'mp.support.status.RESOLVED',
  CLOSED: 'mp.support.status.CLOSED',
};

/**
 * The support inbox. Threads the assistant has escalated appear first, because those
 * are the people waiting on a decision only DairiQ can make. Opening a thread shows the
 * full conversation and the assistant's handover summary, so an administrator can pick
 * up the context without asking the person to repeat themselves.
 */
export default function MarketplaceSupportTab() {
  const { t } = usePreferences();

  const [rows, setRows] = useState<SupportQueueRow[]>([]);
  const [availability, setAvailability] = useState<SupportAvailability | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState<SupportQueueRow | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [threadLoading, setThreadLoading] = useState(false);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [resolution, setResolution] = useState('');

  const activeRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const [queue, status] = await Promise.all([
        fetchSupportQueue(),
        fetchSupportAvailability().catch(() => null),
      ]);
      setRows(queue);
      if (status) setAvailability(status);
      setFailed(false);
      const current = activeRef.current;
      if (current) {
        const refreshed = queue.find((r) => r.id === current);
        if (refreshed) setActive(refreshed);
      }
    } catch {
      setFailed(true);
    }
    setLoading(false);
  }, []);

  const loadThread = useCallback(async (conversationId: string) => {
    const thread = await fetchSupportMessages(conversationId, 300);
    setMessages(thread);
  }, []);

  useEffect(() => {
    load();
    const interval = setInterval(load, POLL_MS);
    return () => clearInterval(interval);
  }, [load]);

  useEffect(() => {
    if (!active) return;
    const interval = setInterval(() => {
      loadThread(active.id).catch(() => {});
    }, POLL_MS);
    return () => clearInterval(interval);
  }, [active, loadThread]);

  useEffect(() => {
    if (!scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages]);

  const openThread = async (row: SupportQueueRow) => {
    activeRef.current = row.id;
    setActive(row);
    setMessages([]);
    setReply('');
    setResolving(false);
    setResolution('');
    setThreadLoading(true);
    try {
      await loadThread(row.id);
    } catch {
      toast.error(t('mp.support.inbox.threadFailed'));
    }
    setThreadLoading(false);
  };

  const closeThread = () => {
    activeRef.current = null;
    setActive(null);
    setMessages([]);
    setReply('');
    setResolving(false);
    setResolution('');
  };

  const sendReply = async () => {
    if (!active || !reply.trim() || busy) return;
    setBusy(true);
    try {
      await adminReplySupport(active.id, reply.trim());
      setReply('');
      await Promise.all([loadThread(active.id), load()]);
    } catch {
      toast.error(t('mp.support.inbox.replyFailed'));
    }
    setBusy(false);
  };

  const takeOver = async () => {
    if (!active || busy) return;
    setBusy(true);
    try {
      await adminTakeoverSupport(active.id);
      toast.success(t('mp.support.inbox.takenOver'));
      await Promise.all([loadThread(active.id), load()]);
    } catch {
      toast.error(t('mp.support.inbox.actionFailed'));
    }
    setBusy(false);
  };

  const resolve = async () => {
    if (!active || busy) return;
    setBusy(true);
    try {
      await adminResolveSupport(active.id, resolution);
      toast.success(t('mp.support.inbox.resolved'));
      closeThread();
      await load();
    } catch {
      toast.error(t('mp.support.inbox.actionFailed'));
    }
    setBusy(false);
  };

  const openCount = rows.filter((r) => r.status === 'WAITING_HUMAN' || r.status === 'HUMAN').length;
  const waitingCount = rows.filter((r) => r.status === 'WAITING_HUMAN').length;
  const teamOnline = availability?.team_online ?? false;
  const awaitingOutOfHours = rows.filter((r) => r.status === 'WAITING_HUMAN' && !teamOnline).length;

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
            {waitingCount > 0 && (
              <Badge variant="outline" className="border-gold-500/30 bg-gold-50 text-gold-700 text-xs">
                {t('mp.support.inbox.waitingCount', { count: String(waitingCount) })}
              </Badge>
            )}
            <Badge variant="outline" className="text-xs">
              {t('mp.support.inbox.openCount', { count: String(openCount) })}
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

      <div className="space-y-3">
        {rows.map((row) => (
          <Card
            key={row.id}
            className={cn(row.status === 'WAITING_HUMAN' && 'border-gold-500/30')}
          >
            <CardContent className="space-y-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold">
                      {row.requester_name || t('mp.disputes.unknownParty')}
                    </p>
                    <Badge variant="outline" className="text-xs">
                      {t(`mp.support.role.${row.requester_role}`)}
                    </Badge>
                    <Badge variant="outline" className={cn('text-xs', supportStatusTone(row.status))}>
                      {t(STATUS_KEY[row.status])}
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
                      {formatDate(row.last_message_at)}
                    </span>
                    <span className="flex items-center gap-1">
                      <MessageSquare className="h-3 w-3" aria-hidden />
                      {t('mp.support.inbox.messageCount', { count: String(row.message_count) })}
                    </span>
                    {row.assigned_admin_name && (
                      <span className="flex items-center gap-1">
                        <UserCog className="h-3 w-3" aria-hidden />
                        {row.assigned_admin_name}
                      </span>
                    )}
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => openThread(row)}>
                  {t('mp.support.inbox.open')}
                </Button>
              </div>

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

      {active && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={closeThread} />
          <Card className="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden">
            <CardHeader className="border-b border-border pb-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <CardTitle className="text-base">
                    {active.requester_name || t('mp.disputes.unknownParty')}
                  </CardTitle>
                  <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <Badge variant="outline" className="text-xs">
                      {t(`mp.support.role.${active.requester_role}`)}
                    </Badge>
                    <Badge variant="outline" className={cn('text-xs', supportStatusTone(active.status))}>
                      {t(STATUS_KEY[active.status])}
                    </Badge>
                    {active.category && (
                      <span>{t(`mp.support.cat.${active.category}`)}</span>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {active.status !== 'HUMAN' && active.status !== 'RESOLVED' && (
                    <Button size="sm" variant="outline" disabled={busy} onClick={takeOver}>
                      <Headset className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                      {t('mp.support.inbox.takeOver')}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => setResolving((v) => !v)}
                  >
                    <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                    {t('mp.support.inbox.resolve')}
                  </Button>
                </div>
              </div>
            </CardHeader>

            {active.ai_summary && (
              <div className="border-b border-border bg-brand-50 px-4 py-2.5">
                <p className="flex items-center gap-1.5 text-xs font-medium text-brand-800">
                  <Sparkles className="h-3 w-3" aria-hidden />
                  {t('mp.support.inbox.summary')}
                </p>
                <p className="mt-0.5 text-sm text-brand-900">{active.ai_summary}</p>
              </div>
            )}

            {resolving && (
              <div className="space-y-2 border-b border-border bg-muted/30 px-4 py-3">
                <Label htmlFor="support-resolution">{t('mp.support.inbox.resolutionLabel')}</Label>
                <Textarea
                  id="support-resolution"
                  rows={2}
                  maxLength={500}
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value)}
                  placeholder={t('mp.support.inbox.resolutionPlaceholder')}
                />
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setResolving(false)}>
                    {t('common.cancel')}
                  </Button>
                  <Button size="sm" disabled={busy} onClick={resolve}>
                    {busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden />}
                    {t('mp.support.inbox.confirmResolve')}
                  </Button>
                </div>
              </div>
            )}

            <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto bg-muted/20 p-4">
              {threadLoading ? (
                <div className="flex items-center justify-center gap-2 py-10 text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  <span className="text-sm">{t('mp.support.loading')}</span>
                </div>
              ) : messages.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  {t('mp.support.inbox.noMessages')}
                </p>
              ) : (
                messages.map((msg) => {
                  const isUser = msg.sender_role === 'USER';
                  const isSystem = msg.sender_role === 'SYSTEM';
                  return (
                    <div key={msg.id} className={cn('flex', isUser && 'justify-end')}>
                      <div className={cn('min-w-0 max-w-[80%]', isSystem && 'mx-auto max-w-full')}>
                        {!isSystem && (
                          <p
                            className={cn(
                              'mb-0.5 flex items-center gap-1 text-[11px] font-medium text-muted-foreground',
                              isUser && 'justify-end'
                            )}
                          >
                            {msg.sender_role === 'AI' && <Sparkles className="h-3 w-3 text-brand-600" aria-hidden />}
                            {msg.sender_role === 'ADMIN' && <ShieldCheck className="h-3 w-3 text-leaf-600" aria-hidden />}
                            {msg.sender_name}
                          </p>
                        )}
                        <div
                          className={cn(
                            'rounded-xl px-3 py-2 text-sm leading-relaxed',
                            isSystem
                              ? 'mx-auto w-fit border border-border bg-muted text-center text-xs text-muted-foreground'
                              : isUser
                                ? 'bg-muted text-foreground'
                                : msg.sender_role === 'ADMIN'
                                  ? 'border border-leaf-200 bg-leaf-50 text-foreground'
                                  : 'border border-brand-200 bg-brand-50 text-foreground'
                          )}
                        >
                          {msg.body}
                        </div>
                        {!isSystem && (
                          <p className={cn('mt-0.5 text-[11px] text-muted-foreground', isUser && 'text-right')}>
                            {formatDate(msg.created_at)}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="space-y-2 border-t border-border p-4">
              <div className="flex gap-2">
                <Input
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  placeholder={t('mp.support.inbox.replyPlaceholder')}
                  maxLength={1000}
                  disabled={busy || threadLoading}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      sendReply();
                    }
                  }}
                  aria-label={t('mp.support.inbox.replyPlaceholder')}
                />
                <Button
                  onClick={sendReply}
                  disabled={busy || threadLoading || !reply.trim()}
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <Send className="h-4 w-4" aria-hidden />
                  )}
                  <span className="ml-1.5 hidden sm:inline">{t('mp.support.send')}</span>
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">{t('mp.support.inbox.replyHint')}</p>
            </div>

            <div className="flex justify-end border-t border-border p-3">
              <Button variant="ghost" onClick={closeThread}>{t('common.close')}</Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
