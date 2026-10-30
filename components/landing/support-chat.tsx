'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MessageCircle, Send, Loader2, X, Sparkles, Headset, CheckCircle2, Clock, Headphones,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Language } from '@/lib/i18n/dictionary';
import { landingT } from '@/lib/i18n/landing/dictionary';
import {
  fetchSupportAvailability, supportIsWithAssistantStatus,
  startSupportVisitorConversation, fetchSupportVisitorConversation,
  fetchSupportVisitorMessages, sendSupportVisitorMessage,
  requestSupportVisitorHuman, runSupportVisitorAssistant, saveSupportVisitorContact,
  type SupportAvailability, type SupportMessage, type SupportVisitorConversation,
} from '@/lib/support';
import { cn } from '@/lib/utils';

const POLL_MS = 7000;
const AVAILABILITY_POLL_MS = 60000;

const TOPICS = ['what', 'start', 'price', 'supplier'] as const;

/**
 * The DairiQ assistant, on the public landing page, for people who have not signed
 * up. A visitor has no account, so the conversation is keyed to a token this
 * browser keeps: they can close the page and come back to the same thread.
 *
 * The panel deliberately sits below the site's navigation in stacking order, so
 * the menu a visitor opened is never trapped underneath it.
 */
export function LandingSupportChat({ lang }: { lang: Language }) {
  const t = useCallback(
    (key: string, params?: Record<string, string | number>, fallback?: string) =>
      landingT(lang, key, params, fallback),
    [lang]
  );

  const [open, setOpen] = useState(false);
  const [conversation, setConversation] = useState<SupportVisitorConversation | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [availability, setAvailability] = useState<SupportAvailability | null>(null);
  const [loading, setLoading] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [sending, setSending] = useState(false);
  const [body, setBody] = useState('');
  const [failed, setFailed] = useState(false);
  const [showContact, setShowContact] = useState(false);
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactState, setContactState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');

  const scrollRef = useRef<HTMLDivElement>(null);

  const withTeam =
    conversation?.status === 'WAITING_HUMAN' || conversation?.status === 'HUMAN';
  const teamOnline = availability?.team_online ?? false;
  const hasContact = Boolean(conversation?.visitor_email || conversation?.visitor_phone);

  const refreshAvailability = useCallback(async () => {
    try {
      setAvailability(await fetchSupportAvailability());
    } catch {
      // Availability is decoration; the conversation must work without it.
    }
  }, []);

  useEffect(() => {
    refreshAvailability();
    const interval = setInterval(refreshAvailability, AVAILABILITY_POLL_MS);
    return () => clearInterval(interval);
  }, [refreshAvailability]);

  const reload = useCallback(async () => {
    if (!conversation) return;
    const [thread, refreshed] = await Promise.all([
      fetchSupportVisitorMessages(conversation.id, 200),
      fetchSupportVisitorConversation(conversation.id),
    ]);
    setMessages(thread);
    if (refreshed) setConversation(refreshed);
  }, [conversation]);

  // The thread is only created and fetched once the panel is opened.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    (async () => {
      setLoading(true);
      try {
        const conv = await startSupportVisitorConversation();
        if (cancelled) return;
        setConversation(conv);
        setMessages(await fetchSupportVisitorMessages(conv.id, 200));
        setFailed(false);
      } catch {
        if (!cancelled) setFailed(true);
      }
      if (!cancelled) setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open || !conversation) return;
    const interval = setInterval(() => {
      reload().catch(() => {});
    }, POLL_MS);
    return () => clearInterval(interval);
  }, [open, conversation, reload]);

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
      await sendSupportVisitorMessage(conversation.id, trimmed);
      await reload();
      setSending(false);

      // Only the assistant answers, and only while it still owns the thread.
      if (supportIsWithAssistantStatus(conversation.status)) {
        setThinking(true);
        try {
          await runSupportVisitorAssistant(conversation.id);
          await reload();
        } catch {
          // Whatever the assistant managed to write stays in the thread, and the
          // visitor can ask for a person if nothing arrives.
        }
        setThinking(false);
      }
    } catch {
      setSending(false);
      setFailed(true);
    }
  };

  const askForHuman = async () => {
    if (!conversation || withTeam) return;
    setThinking(true);
    try {
      await requestSupportVisitorHuman(conversation.id);
      await reload();
      refreshAvailability();
    } catch {
      setFailed(true);
    }
    setThinking(false);
  };

  const saveContact = async () => {
    if (!conversation || contactState === 'saving') return;
    if (!contactEmail.trim() && !contactPhone.trim()) return;

    setContactState('saving');
    try {
      await saveSupportVisitorContact(conversation.id, {
        email: contactEmail,
        phone: contactPhone,
      });
      await reload();
      setContactState('saved');
    } catch {
      setContactState('failed');
    }
  };

  const hoursRange = availability
    ? `${formatHour(availability.hours_start, availability.time_zone)} – ${formatHour(availability.hours_end, availability.time_zone)}`
    : '';

  const teamDetail = !availability
    ? ''
    : teamOnline
      ? t('ls.support.teamHours', { range: hoursRange })
      : availability.next_open_at
        ? t('ls.support.teamBackAt', {
            when: formatWhen(availability.next_open_at, availability.time_zone),
          })
        : t('ls.support.teamAway');

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={t('ls.support.launcher')}
        className={cn(
          'fixed bottom-5 right-4 z-30 flex h-12 items-center gap-2 rounded-full bg-brand-700 px-4 text-sm font-semibold text-white shadow-xl transition-all duration-200 hover:scale-105 hover:bg-brand-800 hover:shadow-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 lg:bottom-6 lg:right-6',
          open && 'scale-95'
        )}
      >
        <span className="relative flex h-5 w-5 items-center justify-center">
          <MessageCircle className="h-5 w-5" aria-hidden />
          <span
            aria-hidden
            className={cn(
              'absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-brand-700 transition-colors',
              teamOnline ? 'bg-leaf-400' : 'bg-gold-400'
            )}
          />
        </span>
        <span className="hidden sm:inline">{t('ls.support.launcher')}</span>
      </button>

      {open && (
        <div className="fixed inset-0 z-40 flex items-end justify-end p-0 sm:p-4">
          <div
            className="absolute inset-0 bg-black/40 backdrop-blur-sm sm:bg-black/20"
            onClick={() => setOpen(false)}
          />
          <div
            className="relative flex h-[85vh] w-full animate-slide-in-right flex-col overflow-hidden rounded-b-none border border-border bg-card shadow-2xl sm:h-[36rem] sm:w-96 sm:rounded-2xl"
            role="dialog"
            aria-label={t('ls.support.title')}
          >
            <div className="flex items-start justify-between gap-2 border-b border-border bg-gradient-to-br from-brand-700 to-brand-800 px-4 py-3 text-white">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-sm font-semibold">
                  <Headset className="h-4 w-4" aria-hidden />
                  {t('ls.support.title')}
                </p>
                <div className="mt-1.5 space-y-1">
                  <p className="flex items-center gap-1.5 text-xs text-white/80">
                    <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-leaf-400" />
                    <span className="font-medium text-white">{t('ls.support.assistant')}</span>
                    <span className="text-leaf-300">{t('ls.support.online')}</span>
                    <span className="hidden text-white/60 sm:inline">
                      · {t('ls.support.always')}
                    </span>
                  </p>
                  <p className="flex items-center gap-1.5 text-xs text-white/80">
                    <span
                      aria-hidden
                      className={cn(
                        'h-1.5 w-1.5 shrink-0 rounded-full',
                        teamOnline ? 'bg-leaf-400' : 'bg-gold-400'
                      )}
                    />
                    <span className="font-medium text-white">{t('ls.support.team')}</span>
                    <span className={teamOnline ? 'text-leaf-300' : 'text-gold-300'}>
                      {teamOnline ? t('ls.support.teamOnline') : t('ls.support.teamAway')}
                    </span>
                  </p>
                  {teamDetail && (
                    <p className="flex items-center gap-1 pl-3 text-[11px] text-white/60">
                      <Clock className="h-3 w-3 shrink-0" aria-hidden />
                      {teamDetail}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="-mr-1 -mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white/80 transition-colors hover:bg-white/10 hover:text-white"
                aria-label={t('ls.support.close')}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto bg-muted/20 p-3">
              {loading ? (
                <div className="flex items-center justify-center gap-2 py-10 text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  <span className="text-sm">{t('ls.support.loading')}</span>
                </div>
              ) : failed && messages.length === 0 ? (
                <div className="py-10 text-center">
                  <p className="text-sm text-muted-foreground">{t('ls.support.loadFailed')}</p>
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-3"
                    onClick={() => setOpen(false)}
                  >
                    {t('ls.support.retry')}
                  </Button>
                </div>
              ) : messages.length === 0 ? (
                <div className="space-y-3 py-6">
                  <p className="mx-auto max-w-xs text-center text-sm text-muted-foreground">
                    {t('ls.support.welcome')}
                  </p>
                  <div className="mx-auto max-w-xs space-y-2">
                    {TOPICS.map((topic) => (
                      <button
                        key={topic}
                        type="button"
                        onClick={() => setBody(t(`ls.support.topic.${topic}`))}
                        className="w-full rounded-xl border border-border bg-background px-3 py-2 text-left text-xs transition-colors hover:border-brand-300 hover:bg-brand-50"
                      >
                        {t(`ls.support.topic.${topic}`)}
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
                            {isMine ? t('ls.support.you') : msg.sender_name}
                          </p>
                        )}
                        <div
                          className={cn(
                            'rounded-xl px-3 py-2 text-sm leading-relaxed',
                            isSystem
                              ? 'mx-auto w-fit border border-border bg-muted text-center text-xs text-muted-foreground'
                              : isMine
                                ? 'bg-brand-700 text-white'
                                : msg.sender_role === 'ADMIN'
                                  ? 'border border-leaf-200 bg-leaf-50 text-foreground'
                                  : 'border border-brand-200 bg-brand-50 text-foreground'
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
                  <span>{t('ls.support.thinking')}</span>
                </div>
              )}
            </div>

            {withTeam ? (
              <div className="flex items-center gap-2 border-t border-border bg-leaf-50 px-3 py-2">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-leaf-600" aria-hidden />
                <p className="text-xs text-leaf-700">{t('ls.support.withTeam')}</p>
              </div>
            ) : conversation?.status === 'WAITING_HUMAN' ? (
              <div className="flex items-center gap-2 border-t border-border bg-gold-50 px-3 py-2">
                <Clock className="h-3.5 w-3.5 shrink-0 text-gold-700" aria-hidden />
                <p className="text-xs text-gold-800">
                  {teamOnline ? t('ls.support.queued') : t('ls.support.queuedAway')}
                </p>
              </div>
            ) : null}

            {showContact && !hasContact && (
              <div className="space-y-2 border-t border-border bg-muted/30 px-3 py-3">
                <p className="text-xs font-medium">{t('ls.support.contactTitle')}</p>
                <p className="text-[11px] text-muted-foreground">{t('ls.support.contactHint')}</p>
                <Input
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder={t('ls.support.contactEmail')}
                  maxLength={200}
                  aria-label={t('ls.support.contactEmail')}
                />
                <Input
                  type="tel"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder={t('ls.support.contactPhone')}
                  maxLength={40}
                  aria-label={t('ls.support.contactPhone')}
                />
                {contactState === 'failed' && (
                  <p className="text-[11px] text-danger-600">{t('ls.support.contactFailed')}</p>
                )}
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setShowContact(false)}>
                    {t('ls.support.close')}
                  </Button>
                  <Button
                    size="sm"
                    disabled={
                      contactState === 'saving' ||
                      (!contactEmail.trim() && !contactPhone.trim())
                    }
                    onClick={saveContact}
                  >
                    {contactState === 'saving' && (
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden />
                    )}
                    {t('ls.support.contactSave')}
                  </Button>
                </div>
              </div>
            )}

            {hasContact && (
              <p className="border-t border-border bg-leaf-50 px-3 py-1.5 text-[11px] text-leaf-700">
                {t('ls.support.contactSaved')}
              </p>
            )}

            <div className="space-y-2 border-t border-border bg-card p-3">
              <div className="flex gap-2">
                <Input
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder={t('ls.support.placeholder')}
                  maxLength={1000}
                  disabled={sending || loading || !conversation}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      send();
                    }
                  }}
                  aria-label={t('ls.support.placeholder')}
                />
                <Button
                  size="icon"
                  onClick={send}
                  disabled={sending || loading || !conversation || !body.trim()}
                  aria-label={t('ls.support.send')}
                >
                  {sending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                </Button>
              </div>

              {!withTeam && (
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={askForHuman}
                    disabled={thinking || loading || !conversation}
                    className="flex items-center gap-1.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
                  >
                    <Headphones className="h-3.5 w-3.5" aria-hidden />
                    {t('ls.support.askHuman')}
                  </button>
                  {!hasContact && !showContact && (
                    <button
                      type="button"
                      onClick={() => setShowContact(true)}
                      className="text-xs font-medium text-brand-700 transition-colors hover:text-brand-800"
                    >
                      {t('ls.support.contactTitle')}
                    </button>
                  )}
                </div>
              )}

              <p className="text-[10px] leading-snug text-muted-foreground/80">
                {t('ls.support.privacy')}
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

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
