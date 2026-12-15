'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MessageCircle, Send, Loader2, X, Sparkles, Headset, CheckCircle2, Clock,
  Ticket, ArrowLeft,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { usePreferences } from '@/lib/preferences-context';
import { supabase } from '@/lib/supabase';
import {
  openSupportConversation, fetchSupportMessages, sendSupportMessage,
  requestSupportHuman, runSupportAssistant, supportIsWithAssistant,
  fetchSupportAvailability, fetchMySupportTickets, supportStatusTone,
  supportPriorityTone, formatAge,
  type SupportAvailability, type SupportConversation, type SupportMessage,
} from '@/lib/support';
import { cn } from '@/lib/utils';

const POLL_MS = 6000;
const AVAILABILITY_POLL_MS = 60000;

const STATUS_KEY: Record<SupportConversation['status'], string> = {
  AI: 'mp.support.status.AI',
  WAITING_HUMAN: 'mp.support.status.WAITING_HUMAN',
  HUMAN: 'mp.support.status.HUMAN',
  RESOLVED: 'mp.support.status.RESOLVED',
  CLOSED: 'mp.support.status.CLOSED',
};

const PRIORITY_KEY: Record<SupportConversation['priority'], string> = {
  CRITICAL: 'mp.support.priority.CRITICAL',
  HIGH: 'mp.support.priority.HIGH',
  MEDIUM: 'mp.support.priority.MEDIUM',
  LOW: 'mp.support.priority.LOW',
};

/** Who wrote a message, as it appears in the thread. */
const SENDER_STYLE: Record<SupportMessage['sender_role'], string> = {
  USER: 'bg-primary text-primary-foreground',
  AI: 'border border-brand-200 bg-brand-50 text-foreground',
  ADMIN: 'border border-leaf-200 bg-leaf-50 text-foreground',
  SYSTEM: 'border border-border bg-muted text-muted-foreground',
};

function formatHour(hour: number, timeZone: string): string {
  const date = new Date(Date.UTC(2020, 0, 1, hour % 24, 0, 0));
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  }).format(date);
}

function formatWhen(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  }).format(new Date(iso));
}

/**
 * The support conversation, available from anywhere in the app. The assistant
 * answers first and gathers the details; a DairiQ team member can join at any
 * point, and the header says plainly who is handling the thread.
 *
 * Two separate facts are shown, because they are genuinely different: the
 * assistant is reachable at any hour, while the team keeps the hours DairiQ has
 * configured. Availability comes from the database so every viewer — supplier,
 * driver or farmer — sees the same answer.
 */
export function SupportChatWidget() {
  const { t } = usePreferences();

  const [open, setOpen] = useState(false);
  const [conversation, setConversation] = useState<SupportConversation | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [availability, setAvailability] = useState<SupportAvailability | null>(null);
  const [loading, setLoading] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [sending, setSending] = useState(false);
  const [body, setBody] = useState('');
  const [failed, setFailed] = useState(false);
  const [unread, setUnread] = useState(0);
  const [view, setView] = useState<'options' | 'chat' | 'tickets'>('options');
  const [whatsapp, setWhatsapp] = useState<{ phone: string; message: string; enabled: boolean }>({ phone: '', message: '', enabled: false });
  const [tickets, setTickets] = useState<SupportConversation[]>([]);
  const [ticketsLoading, setTicketsLoading] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const openRef = useRef(false);
  const countRef = useRef(0);

  const withTeam = conversation?.status === 'WAITING_HUMAN' || conversation?.status === 'HUMAN';
  const teamOnline = availability?.team_online ?? false;

  const load = useCallback(async (conversationId: string, markRead: boolean) => {
    const [thread, refreshed] = await Promise.all([
      fetchSupportMessages(conversationId, 200),
      openSupportConversation(),
    ]);
    setMessages(thread);
    setConversation(refreshed);

    if (thread.length > countRef.current) {
      if (!markRead) setUnread((n) => n + (thread.length - countRef.current));
      countRef.current = thread.length;
    }
    setFailed(false);
  }, []);

  const start = useCallback(async (markRead: boolean) => {
    setLoading(true);
    try {
      const conv = await openSupportConversation();
      setConversation(conv);
      await load(conv.id, markRead);
    } catch {
      setFailed(true);
    }
    setLoading(false);
  }, [load]);

  const refreshAvailability = useCallback(async () => {
    try {
      setAvailability(await fetchSupportAvailability());
    } catch {
      // Availability is decoration; the conversation must still work without it.
    }
  }, []);

  useEffect(() => {
    let active = true;
    supabase.from('site_settings').select('whatsapp_phone, whatsapp_enabled, whatsapp_message').eq('id', 1).maybeSingle()
      .then(({ data }) => {
        if (!active || !data) return;
        const phone = String(data.whatsapp_phone || '').replace(/[^0-9]/g, '');
        setWhatsapp({ phone, message: String(data.whatsapp_message || 'Hello DairiQ, I need assistance.'), enabled: data.whatsapp_enabled === true && /^\\d{8,15}$/.test(phone) });
      }).catch(() => {});
    return () => { active = false; };
  }, []);

  // Loaded up front so the launcher can show the team's status before opening.
  useEffect(() => {
    refreshAvailability();
    const interval = setInterval(refreshAvailability, AVAILABILITY_POLL_MS);
    return () => clearInterval(interval);
  }, [refreshAvailability]);

  // The thread itself is only fetched once the widget is opened.
  useEffect(() => {
    if (!open || view !== 'chat') return;
    start(true);
  }, [open, view, start]);

  useEffect(() => {
    openRef.current = open;
    if (open) setUnread(0);
  }, [open]);

  useEffect(() => {
    if (!open || !conversation) return;
    const interval = setInterval(() => {
      load(conversation.id, openRef.current).catch(() => {});
    }, POLL_MS);
    return () => clearInterval(interval);
  }, [open, conversation, load]);

  useEffect(() => {
    if (!open || !scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, open, thinking]);

  const send = async () => {
    const trimmed = body.trim();
    if (!trimmed || !conversation || sending) return;

    setSending(true);
    setBody('');
    try {
      await sendSupportMessage(conversation.id, trimmed);
      await load(conversation.id, true);
      setSending(false);

      // Only the assistant answers, and only while it still owns the thread.
      if (supportIsWithAssistant(conversation.status)) {
        setThinking(true);
        try {
          await runSupportAssistant(conversation.id);
          await load(conversation.id, true);
        } catch {
          // The thread keeps whatever the assistant managed to write, and the
          // person can ask for a human if nothing arrives.
        }
        setThinking(false);
      }
    } catch {
      setSending(false);
      setFailed(true);
    }
  };

  const showTickets = async () => {
    setView('tickets');
    setTicketsLoading(true);
    try {
      setTickets(await fetchMySupportTickets(50));
    } catch {
      setTickets([]);
    }
    setTicketsLoading(false);
  };

  const askForHuman = async () => {
    if (!conversation || withTeam) return;
    setThinking(true);
    try {
      await requestSupportHuman(conversation.id);
      await load(conversation.id, true);
      refreshAvailability();
    } catch {
      setFailed(true);
    }
    setThinking(false);
  };

  const hoursRange = availability
    ? `${formatHour(availability.hours_start, availability.time_zone)} – ${formatHour(availability.hours_end, availability.time_zone)}`
    : '';

  const teamDetail = !availability
    ? ''
    : teamOnline
      ? t('mp.support.teamHours', { range: hoursRange })
      : availability.next_open_at
        ? t('mp.support.teamBackAt', {
            when: formatWhen(availability.next_open_at, availability.time_zone),
          })
        : t('mp.support.teamAway');

  return (
    <>
      <button
        type="button"
        onClick={() => { if (!open) setView('options'); setOpen((v) => !v); }}
        aria-expanded={open}
        aria-label={t('mp.support.open')}
        className={cn(
          'fixed bottom-20 right-4 z-40 flex h-12 items-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-lg transition-all duration-200 hover:scale-105 hover:shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 lg:bottom-6 lg:right-6',
          open && 'scale-95'
        )}
      >
        <span className="relative flex h-5 w-5 items-center justify-center">
          <MessageCircle className="h-5 w-5" aria-hidden />
          <span
            aria-hidden
            className={cn(
              'absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-primary transition-colors',
              teamOnline ? 'bg-leaf-400' : 'bg-gold-400'
            )}
          />
        </span>
        <span className="hidden sm:inline">{t('mp.support.button')}</span>
        {unread > 0 && !open && (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-danger-500 px-1.5 text-[11px] font-bold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-end p-0 sm:p-4">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm sm:bg-black/20" onClick={() => setOpen(false)} />
          <Card
            className="relative flex h-[85vh] w-full animate-slide-in-right flex-col overflow-hidden rounded-b-none sm:h-[38rem] sm:w-96 sm:rounded-xl"
            role="dialog"
            aria-label={t('mp.support.title')}
          >
            <div className="flex items-start justify-between gap-2 border-b border-border bg-card px-4 py-3">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-sm font-semibold">
                  <Headset className="h-4 w-4 text-primary" aria-hidden />
                  {t('mp.support.title')}
                  {conversation?.ticket_number && (
                    <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">
                      {conversation.ticket_number}
                    </span>
                  )}
                </p>
                <div className="mt-1 space-y-0.5">
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span
                      aria-hidden
                      className="h-1.5 w-1.5 shrink-0 rounded-full bg-leaf-500"
                    />
                    <span className="font-medium text-foreground">{t('mp.support.assistant')}</span>
                    <span className="text-leaf-700">{t('mp.support.online')}</span>
                    <span className="hidden text-muted-foreground/70 sm:inline">
                      · {t('mp.support.alwaysAvailable')}
                    </span>
                  </p>
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span
                      aria-hidden
                      className={cn(
                        'h-1.5 w-1.5 shrink-0 rounded-full',
                        teamOnline ? 'bg-leaf-500' : 'bg-gold-500'
                      )}
                    />
                    <span className="font-medium text-foreground">{t('mp.support.teamName')}</span>
                    <span className={teamOnline ? 'text-leaf-700' : 'text-gold-700'}>
                      {teamOnline ? t('mp.support.online') : t('mp.support.away')}
                    </span>
                  </p>
                  {teamDetail && (
                    <p className="flex items-center gap-1 pl-3 text-[11px] text-muted-foreground">
                      <Clock className="h-3 w-3 shrink-0" aria-hidden />
                      {teamDetail}
                    </p>
                  )}
                  {view !== 'options' && (
                    <button
                      type="button"
                      onClick={() => (view === 'tickets' ? setView('chat') : showTickets())}
                      className="flex items-center gap-1 pl-3 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {view === 'tickets' ? <ArrowLeft className="h-3 w-3" aria-hidden /> : <Ticket className="h-3 w-3" aria-hidden />}
                      {view === 'tickets' ? t('mp.support.my.back') : t('mp.support.my.view')}
                    </button>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="-mr-1 -mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-muted"
                aria-label={t('common.close')}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {view === 'options' ? (
              <div className="flex-1 space-y-3 bg-muted/20 p-4">
                <p className="text-sm text-muted-foreground">Choose how you would like to contact the DairiQ support team.</p>
                <button type="button" onClick={() => setView('chat')} className="flex w-full items-center gap-3 rounded-xl border border-border bg-background p-4 text-left transition-colors hover:border-primary/40 hover:bg-primary/5">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><Headset className="h-5 w-5" /></span>
                  <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">Chat in DairiQ</span><span className="mt-0.5 block text-xs text-muted-foreground">AI assistance, support team escalation and trackable support tickets.</span></span>
                  <ArrowLeft className="h-4 w-4 rotate-180 text-muted-foreground" />
                </button>
                {whatsapp.enabled && (
                  <a href={`https://wa.me/${whatsapp.phone}?text=${encodeURIComponent(whatsapp.message)}`} target="_blank" rel="noopener noreferrer" className="flex w-full items-center gap-3 rounded-xl border border-leaf-300 bg-background p-4 text-left transition-colors hover:border-leaf-500 hover:bg-leaf-50">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-leaf-100 text-leaf-700"><MessageCircle className="h-5 w-5" /></span>
                    <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">Chat on WhatsApp</span><span className="mt-0.5 block text-xs text-muted-foreground">Continue directly with DairiQ on WhatsApp.</span></span>
                    <ExternalLink className="h-4 w-4 text-muted-foreground" />
                  </a>
                )}
                <p className="px-1 text-center text-[11px] text-muted-foreground">WhatsApp opens outside DairiQ. In-app conversations remain available in your support history.</p>
              </div>
            {marker}
                      <ArrowLeft className="h-3 w-3" aria-hidden />
                    ) : (
                      <Ticket className="h-3 w-3" aria-hidden />
                    )}
                    {view === 'tickets' ? t('mp.support.my.back') : t('mp.support.my.view')}
                  </button>}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="-mr-1 -mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-muted"
                aria-label={t('common.close')}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {view === 'tickets' ? (
              <div className="flex-1 space-y-2 overflow-y-auto bg-muted/20 p-3">
                <p className="px-1 text-xs text-muted-foreground">{t('mp.support.my.intro')}</p>
                {ticketsLoading ? (
                  <div className="flex items-center justify-center gap-2 py-10 text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    <span className="text-sm">{t('mp.support.loading')}</span>
                  </div>
                ) : tickets.length === 0 ? (
                  <p className="py-10 text-center text-sm text-muted-foreground">
                    {t('mp.support.my.empty')}
                  </p>
                ) : (
                  tickets.map((ticket) => (
                    <div
                      key={ticket.id}
                      className="rounded-tile border border-border bg-background p-3"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold tabular-nums">
                          {ticket.ticket_number ?? t('mp.support.my.unticketed')}
                        </span>
                        <span
                          className={cn(
                            'rounded-full border px-2 py-0.5 text-[11px] font-medium',
                            supportStatusTone(ticket.status)
                          )}
                        >
                          {t(STATUS_KEY[ticket.status])}
                        </span>
                        <span
                          className={cn(
                            'rounded-full border px-2 py-0.5 text-[11px] font-medium',
                            supportPriorityTone(ticket.priority)
                          )}
                        >
                          {t(PRIORITY_KEY[ticket.priority])}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {ticket.category ? `${t(`mp.support.cat.${ticket.category}`)} · ` : ''}
                        {t('mp.support.my.age', {
                          age: formatAge(
                            Math.max(0, (Date.now() - new Date(ticket.created_at).getTime()) / 60000)
                          ),
                        })}
                      </p>
                      {ticket.resolution && (
                        <p className="mt-1.5 rounded-md border border-leaf-200 bg-leaf-50 px-2 py-1 text-xs text-leaf-800">
                          {ticket.resolution}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            ) : (
            <div
              ref={scrollRef}
              className="flex-1 space-y-3 overflow-y-auto bg-muted/20 p-3"
            >
              {loading ? (
                <div className="flex items-center justify-center gap-2 py-10 text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  <span className="text-sm">{t('mp.support.loading')}</span>
                </div>
              ) : failed && messages.length === 0 ? (
                <div className="py-10 text-center">
                  <p className="text-sm text-muted-foreground">{t('mp.support.loadFailed')}</p>
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-3"
                    onClick={() => start(true)}
                  >
                    {t('mp.retry')}
                  </Button>
                </div>
              ) : messages.length === 0 ? (
                <div className="space-y-3 py-6">
                  <p className="text-center text-sm text-muted-foreground">
                    {t('mp.support.intro')}
                  </p>
                  {availability && !teamOnline && (
                    <p className="mx-auto max-w-xs rounded-tile border border-gold-500/30 bg-gold-50 px-3 py-2 text-center text-xs text-gold-800">
                      {t('mp.support.offlineNote')}
                    </p>
                  )}
                  <div className="mx-auto max-w-xs space-y-2">
                    {['payouts', 'verification', 'delivery'].map((topic) => (
                      <button
                        key={topic}
                        type="button"
                        onClick={() => setBody(t(`mp.support.topic.${topic}`))}
                        className="w-full rounded-tile border border-border bg-background px-3 py-2 text-left text-xs transition-colors hover:border-primary/30 hover:bg-primary/5"
                      >
                        {t(`mp.support.topic.${topic}`)}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg) => {
                  const isMine = msg.sender_role === 'USER';
                  const isSystem = msg.sender_role === 'SYSTEM';
                  return (
                    <div key={msg.id} className={cn('flex', isMine && 'justify-end')}>
                      <div className={cn('min-w-0 max-w-[85%]', isSystem && 'mx-auto max-w-full')}>
                        {!isSystem && (
                          <p
                            className={cn(
                              'mb-0.5 text-[11px] font-medium text-muted-foreground',
                              isMine && 'text-right'
                            )}
                          >
                            {isMine ? t('mp.support.you') : msg.sender_name}
                          </p>
                        )}
                        <div
                          className={cn(
                            'rounded-xl px-3 py-2 text-sm leading-relaxed',
                            SENDER_STYLE[msg.sender_role],
                            isSystem && 'mx-auto w-fit text-center text-xs'
                          )}
                        >
                          {msg.body}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}

              {thinking && (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full border border-brand-200 bg-brand-50">
                    <Sparkles className="h-3 w-3 text-brand-600" aria-hidden />
                  </span>
                  <span className="flex gap-1">
                    {[0, 150, 300].map((delay) => (
                      <span
                        key={delay}
                        className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/50"
                        style={{ animationDelay: `${delay}ms` }}
                      />
                    ))}
                  </span>
                  <span>{t('mp.support.thinking')}</span>
                </div>
              )}
            </div>
              )}

            {view === 'chat' && (withTeam ? (
              <div className="flex items-center gap-2 border-t border-border bg-leaf-50 px-3 py-2">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-leaf-600" aria-hidden />
                <p className="text-xs text-leaf-700">{t('mp.support.teamJoined')}</p>
              </div>
            ) : conversation?.status === 'WAITING_HUMAN' ? (
              <div className="flex items-center gap-2 border-t border-border bg-gold-50 px-3 py-2">
                <Clock className="h-3.5 w-3.5 shrink-0 text-gold-700" aria-hidden />
                <p className="text-xs text-gold-800">
                  {teamOnline ? t('mp.support.queued') : t('mp.support.queuedOffline')}
                </p>
              </div>
            ) : null)}

            {view === 'chat' && (
            <div className="space-y-2 border-t border-border bg-card p-3">              <div className="flex gap-2">
                <Input
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder={t('mp.support.placeholder')}
                  maxLength={1000}
                  disabled={sending || loading}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      send();
                    }
                  }}
                  aria-label={t('mp.support.placeholder')}
                />
                <Button
                  size="icon"
                  onClick={send}
                  disabled={sending || loading || !body.trim()}
                  aria-label={t('mp.support.send')}
                >
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                </Button>
              </div>

              {!withTeam && (
                <button
                  type="button"
                  onClick={askForHuman}
                  disabled={thinking || loading}
                  className="flex w-full items-center justify-center gap-1.5 rounded-md py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
                >
                  <Headset className="h-3.5 w-3.5" aria-hidden />
                  {teamOnline ? t('mp.support.askHuman') : t('mp.support.askHumanOffline')}
                </button>
              )}
            </div>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
