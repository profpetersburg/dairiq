'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Loader2, Sparkles, Send, CheckCircle2, Clock, ShieldCheck, X,
  UserCog, StickyNote, Wrench, History, Headset, ArrowLeftRight,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import { usePreferences } from '@/lib/preferences-context';
import {
  fetchSupportTicket, fetchSupportMessages, fetchSupportAudit, fetchSupportAgents,
  adminReplySupport, adminTakeoverSupport, adminResolveSupport, adminSetSupportStatus,
  adminAssignSupport, adminSetSupportPriority, adminAddSupportNote,
  supportStatusTone, supportPriorityTone, supportQueueTone, formatAge,
  SUPPORT_PRIORITIES,
  type SupportTicketDetail, type SupportMessage, type SupportAuditEntry,
  type SupportAgent, type SupportConversationStatus, type SupportPriority,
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

/** The statuses an administrator can move a ticket to by hand. */
const MANUAL_STATUSES: SupportConversationStatus[] = [
  'AI', 'WAITING_HUMAN', 'HUMAN', 'RESOLVED', 'CLOSED',
];

const AUDIT_KEY: Record<string, string> = {
  REPLIED: 'mp.support.audit.REPLIED',
  ESCALATED: 'mp.support.audit.ESCALATED',
  REQUESTED_HUMAN: 'mp.support.audit.REQUESTED_HUMAN',
  TAKEN_OVER: 'mp.support.audit.TAKEN_OVER',
  ASSIGNED: 'mp.support.audit.ASSIGNED',
  PRIORITY_CHANGED: 'mp.support.audit.PRIORITY_CHANGED',
  STATUS_CHANGED: 'mp.support.audit.STATUS_CHANGED',
  NOTE_ADDED: 'mp.support.audit.NOTE_ADDED',
  RESOLVED: 'mp.support.audit.RESOLVED',
};

type Props = {
  ticketId: string;
  onClose: () => void;
  /** Called after anything that changes the queue, so the list can refresh. */
  onChanged: () => void;
};

/**
 * One support ticket in full: the conversation, the assistant's handover, what was
 * already tried, the staff-only notes and the audit trail — with the controls an
 * administrator needs to own it. Everything a colleague needs is on this screen so
 * the person who raised it is never asked to repeat themselves.
 */
export default function SupportTicketDrawer({ ticketId, onClose, onChanged }: Props) {
  const { t } = usePreferences();

  const [ticket, setTicket] = useState<SupportTicketDetail | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [audit, setAudit] = useState<SupportAuditEntry[]>([]);
  const [agents, setAgents] = useState<SupportAgent[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState('');
  const [note, setNote] = useState('');
  const [showNote, setShowNote] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [resolution, setResolution] = useState('');

  const scrollRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async (markRead: boolean) => {
    try {
      const [detail, thread, trail] = await Promise.all([
        fetchSupportTicket(ticketId),
        fetchSupportMessages(ticketId, 300),
        fetchSupportAudit(ticketId, 100),
      ]);
      setTicket(detail);
      setMessages(thread);
      setAudit(trail);
      setFailed(false);
      if (markRead) setResolution(detail?.resolution ?? '');
    } catch {
      setFailed(true);
    }
    setLoading(false);
  }, [ticketId]);

  useEffect(() => {
    load(true);
  }, [load]);

  // Agents are a small, slow-changing list; fetched once.
  useEffect(() => {
    fetchSupportAgents().then(setAgents).catch(() => setAgents([]));
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      load(false).catch(() => {});
    }, POLL_MS);
    return () => clearInterval(interval);
  }, [load]);

  useEffect(() => {
    if (!scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages]);

  const run = async (action: () => Promise<unknown>, successKey: string) => {
    setBusy(true);
    try {
      await action();
      toast.success(t(successKey));
      await load(false);
      onChanged();
    } catch {
      toast.error(t('mp.support.inbox.actionFailed'));
    }
    setBusy(false);
  };

  const sendReply = () =>
    run(async () => {
      await adminReplySupport(ticketId, reply.trim());
      setReply('');
    }, 'mp.support.inbox.replied');

  const addNote = () =>
    run(async () => {
      await adminAddSupportNote(ticketId, note.trim());
      setNote('');
      setShowNote(false);
    }, 'mp.support.inbox.noteAdded');

  const resolve = () =>
    run(async () => {
      await adminResolveSupport(ticketId, resolution);
      setResolving(false);
    }, 'mp.support.inbox.resolved');

  const takeOver = () => run(
    () => adminTakeoverSupport(ticketId),
    'mp.support.inbox.takenOver'
  );

  const assign = (adminUserId: string) => run(
    () => adminAssignSupport(ticketId, adminUserId),
    'mp.support.inbox.assigned'
  );

  const setPriority = (priority: SupportPriority) => run(
    () => adminSetSupportPriority(ticketId, priority),
    'mp.support.inbox.priorityChanged'
  );

  const setStatus = (status: SupportConversationStatus) => run(
    () => adminSetSupportStatus(ticketId, status),
    'mp.support.inbox.statusChanged'
  );

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <Card className="relative flex h-[95vh] w-full max-w-3xl flex-col overflow-hidden rounded-b-none sm:h-[88vh] sm:rounded-xl">
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold tabular-nums">
                {ticket?.ticket_number ?? t('mp.support.my.unticketed')}
              </span>
              {ticket && (
                <>
                  <Badge variant="outline" className={cn('text-xs', supportQueueTone(ticket.queue_state))}>
                    {t(`mp.support.queue.${ticket.queue_state}`)}
                  </Badge>
                  <Badge variant="outline" className={cn('text-xs', supportPriorityTone(ticket.priority))}>
                    {t(`mp.support.priority.${ticket.priority}`)}
                  </Badge>
                  {ticket.category && (
                    <Badge variant="outline" className="text-xs">
                      {t(`mp.support.cat.${ticket.category}`)}
                    </Badge>
                  )}
                  {ticket.source === 'LANDING' && (
                    <Badge
                      variant="outline"
                      className="border-brand-200 bg-brand-50 text-xs text-brand-700"
                    >
                      {t('mp.support.inbox.landing')}
                    </Badge>
                  )}
                </>
              )}
            </div>
            <p className="mt-1 truncate text-sm font-medium">
              {ticket?.requester_name || t('mp.disputes.unknownParty')}
            </p>
            {ticket && (
              <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                <span>{t(`mp.support.role.${ticket.requester_role}`)}</span>
                {ticket.requester_email && <span>{ticket.requester_email}</span>}
                {ticket.requester_phone && <span>{ticket.requester_phone}</span>}
                <span className="flex items-center gap-1">
                  <Clock className="h-3 w-3" aria-hidden />
                  {t('mp.support.inbox.age', { age: formatAge(ticket.age_minutes) })}
                </span>
                <span>{t('mp.support.inbox.messageCount', { count: String(ticket.message_count) })}</span>
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="-mr-1 -mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-muted"
            aria-label={t('common.close')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* The assistant's handover, what it already tried, and what only the team sees. */}
        {ticket && (
          <div className="space-y-2 border-b border-border bg-muted/20 px-4 py-3">
            {ticket.ai_summary && (
              <div className="rounded-tile border border-brand-200 bg-brand-50 px-3 py-2">
                <p className="flex items-center gap-1.5 text-xs font-medium text-brand-800">
                  <Sparkles className="h-3 w-3" aria-hidden />
                  {t('mp.support.inbox.summary')}
                </p>
                <p className="mt-0.5 text-sm text-brand-900">{ticket.ai_summary}</p>
              </div>
            )}

            {ticket.escalated_reason && (
              <div className="rounded-tile border border-gold-500/30 bg-gold-50 px-3 py-2">
                <p className="flex items-center gap-1.5 text-xs font-medium text-gold-800">
                  <ArrowLeftRight className="h-3 w-3" aria-hidden />
                  {t('mp.support.inbox.escalatedReason')}
                </p>
                <p className="mt-0.5 text-sm text-gold-900">{ticket.escalated_reason}</p>
              </div>
            )}

            {ticket.troubleshooting_log && (
              <div className="rounded-tile border border-border bg-background px-3 py-2">
                <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Wrench className="h-3 w-3" aria-hidden />
                  {t('mp.support.inbox.troubleshooting')}
                </p>
                <p className="mt-0.5 whitespace-pre-line text-sm">{ticket.troubleshooting_log}</p>
              </div>
            )}

            {ticket.internal_notes && (
              <div className="rounded-tile border border-border bg-background px-3 py-2">
                <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <StickyNote className="h-3 w-3" aria-hidden />
                  {t('mp.support.inbox.internalNotes')}
                  <span className="font-normal">{t('mp.support.inbox.internalNotesHint')}</span>
                </p>
                <p className="mt-0.5 whitespace-pre-line text-sm">{ticket.internal_notes}</p>
              </div>
            )}

            {ticket.resolution && (
              <div className="rounded-tile border border-leaf-200 bg-leaf-50 px-3 py-2">
                <p className="flex items-center gap-1.5 text-xs font-medium text-leaf-800">
                  <CheckCircle2 className="h-3 w-3" aria-hidden />
                  {t('mp.support.inbox.resolutionLabel')}
                </p>
                <p className="mt-0.5 text-sm text-leaf-900">{ticket.resolution}</p>
              </div>
            )}
          </div>
        )}

        {/* Controls */}
        {ticket && (
          <div className="grid gap-3 border-b border-border px-4 py-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label className="text-xs">{t('mp.support.inbox.assignee')}</Label>
              <Select
                value={ticket.assigned_admin_user_id ?? 'NONE'}
                onValueChange={(v) => v !== 'NONE' && assign(v)}
              >
                <SelectTrigger className="h-9">
                  <SelectValue placeholder={t('mp.support.inbox.unassigned')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE" disabled>
                    {t('mp.support.inbox.unassigned')}
                  </SelectItem>
                  {agents.map((a) => (
                    <SelectItem key={a.user_id} value={a.user_id}>
                      {a.full_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs">{t('mp.support.inbox.priorityLabel')}</Label>
              <Select
                value={ticket.priority}
                onValueChange={(v) => setPriority(v as SupportPriority)}
              >
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {SUPPORT_PRIORITIES.map((p) => (
                    <SelectItem key={p} value={p}>{t(`mp.support.priority.${p}`)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs">{t('mp.support.inbox.statusLabel')}</Label>
              <Select
                value={ticket.status}
                onValueChange={(v) => setStatus(v as SupportConversationStatus)}
              >
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {MANUAL_STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>{t(STATUS_KEY[s])}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:col-span-3">
              {ticket.status !== 'HUMAN' && ticket.status !== 'CLOSED' && (
                <Button size="sm" variant="outline" disabled={busy} onClick={takeOver}>
                  <Headset className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                  {t('mp.support.inbox.takeOver')}
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => setShowNote((v) => !v)}
              >
                <StickyNote className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                {t('mp.support.inbox.addNote')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => setResolving((v) => !v)}
              >
                <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                {t('mp.support.inbox.resolve')}
              </Button>
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <UserCog className="h-3 w-3" aria-hidden />
                {ticket.assigned_admin_name ?? t('mp.support.inbox.unassigned')}
              </span>
            </div>
          </div>
        )}

        {showNote && (
          <div className="space-y-2 border-b border-border bg-muted/30 px-4 py-3">
            <Label htmlFor="support-note">{t('mp.support.inbox.noteLabel')}</Label>
            <Textarea
              id="support-note"
              rows={2}
              maxLength={2000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t('mp.support.inbox.notePlaceholder')}
            />
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setShowNote(false)}>
                {t('common.cancel')}
              </Button>
              <Button size="sm" disabled={busy || !note.trim()} onClick={addNote}>
                {t('mp.support.inbox.saveNote')}
              </Button>
            </div>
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
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              <span className="text-sm">{t('mp.support.loading')}</span>
            </div>
          ) : failed ? (
            <div className="py-10 text-center">
              <p className="text-sm text-muted-foreground">{t('mp.support.inbox.threadFailed')}</p>
              <Button size="sm" variant="outline" className="mt-3" onClick={() => load(true)}>
                {t('mp.retry')}
              </Button>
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

          {audit.length > 0 && (
            <div className="mt-4 rounded-tile border border-border bg-background p-3">
              <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <History className="h-3 w-3" aria-hidden />
                {t('mp.support.inbox.auditTitle')}
              </p>
              <div className="mt-2 space-y-1.5">
                {audit.map((entry) => (
                  <div key={entry.id} className="flex flex-wrap items-baseline gap-x-2 text-xs">
                    <span className="font-medium">{t(AUDIT_KEY[entry.action] ?? entry.action)}</span>
                    <span className="text-muted-foreground">{entry.actor_name}</span>
                    <span className="text-muted-foreground/70">{formatDate(entry.created_at)}</span>
                    {entry.detail && (
                      <span className="w-full text-muted-foreground">{entry.detail}</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="space-y-2 border-t border-border p-4">
          <div className="flex gap-2">
            <Input
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              placeholder={t('mp.support.inbox.replyPlaceholder')}
              maxLength={1000}
              disabled={busy || loading}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (reply.trim()) sendReply();
                }
              }}
              aria-label={t('mp.support.inbox.replyPlaceholder')}
            />
            <Button
              onClick={sendReply}
              disabled={busy || loading || !reply.trim()}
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
      </Card>
    </div>
  );
}
