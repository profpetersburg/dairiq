'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Loader2, MessageCircle, Send, Paperclip, FileText, Phone, Check, CheckCheck, Search, X,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import { useFarm } from '@/lib/farm-context';
import { usePreferences } from '@/lib/preferences-context';
import {
  fetchVetConversations, fetchVetChatMessages, sendVetChatMessage,
  uploadVetChatAttachment, fetchVetChatAttachmentUrl, markConversationRead,
  subscribeVetChatMessages, whatsappVetLink, fetchVetChatUnreadCounts,
  type VetConversation, type VetChatMessage,
} from '@/lib/vet-chat';
import { cn } from '@/lib/utils';

const POLL_MS = 8000;

export function VetMessagesSection() {
  const { t } = usePreferences();
  const { isVeterinarian } = useFarm();
  const role: 'FARM' | 'VET' = isVeterinarian ? 'VET' : 'FARM';

  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [conversations, setConversations] = useState<VetConversation[]>([]);
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [search, setSearch] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<'list' | 'thread'>('list');

  const load = useCallback(async () => {
    try {
      const [convs, unreadCounts] = await Promise.all([
        fetchVetConversations(role),
        fetchVetChatUnreadCounts(),
      ]);
      setConversations(convs);
      setUnread(unreadCounts);
      setFailed(false);
    } catch {
      setFailed(true);
    }
    setLoading(false);
  }, [role]);

  useEffect(() => { load(); }, [load]);

  // A chat started elsewhere (health tab, herd detail) lands on this section.
  useEffect(() => {
    if (loading) return;
    const openId = sessionStorage.getItem('dairiq:pending-vet-chat');
    if (openId && conversations.some((c) => c.id === openId)) {
      setActiveId(openId);
      setMobileView('thread');
      setUnread((prev) => ({ ...prev, [openId]: 0 }));
      sessionStorage.removeItem('dairiq:pending-vet-chat');
    }
  }, [loading, conversations]);

  const active = conversations.find((c) => c.id === activeId) ?? null;

  const filtered = conversations.filter((c) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    const vet = c.veterinarian_profiles?.full_name ?? '';
    const farm = c.farms?.name ?? '';
    const animal = c.animals ? `${c.animals.tag} ${c.animals.name}` : '';
    return (
      vet.toLowerCase().includes(q)
      || farm.toLowerCase().includes(q)
      || animal.toLowerCase().includes(q)
      || (c.subject ?? '').toLowerCase().includes(q)
    );
  });

  const openConversation = (id: string) => {
    setActiveId(id);
    setMobileView('thread');
    setUnread((prev) => ({ ...prev, [id]: 0 }));
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (failed) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
          <MessageCircle className="h-10 w-10 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">{t('vet.chat.loadFailed')}</p>
          <Button variant="outline" size="sm" onClick={load}>{t('common.retry')}</Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-display text-base font-bold">{t('vet.chat.title')}</h3>
        <div className="relative w-full max-w-xs">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('vet.chat.search')}
            className="pl-8"
            aria-label={t('vet.chat.search')}
          />
        </div>
      </div>

      {conversations.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
            <MessageCircle className="h-10 w-10 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              {role === 'FARM' ? t('vet.chat.noConversationsFarm') : t('vet.chat.noConversationsVet')}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <div className={cn('space-y-2', mobileView === 'thread' && 'hidden lg:block')}>
            {filtered.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => openConversation(c.id)}
                className={cn(
                  'flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors hover:bg-muted/40',
                  c.id === activeId && 'border-primary bg-muted/50',
                )}
              >
                <Avatar path={c.veterinarian_profiles?.photo_path} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-medium">
                      {role === 'FARM'
                        ? c.veterinarian_profiles?.full_name ?? '—'
                        : c.farms?.name ?? '—'}
                    </p>
                    {(unread[c.id] ?? 0) > 0 && (
                      <Badge className="h-5 min-w-5 justify-center rounded-full px-1.5 text-[10px]">{unread[c.id]}</Badge>
                    )}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {c.animals ? `${c.animals.tag} ${c.animals.name}` : (c.farms?.name ?? '')}
                  </p>
                  {c.last_message_at && (
                    <p className="truncate text-[11px] text-muted-foreground">
                      {new Date(c.last_message_at).toLocaleString()}
                    </p>
                  )}
                </div>
              </button>
            ))}
            {filtered.length === 0 && (
              <p className="py-6 text-center text-sm text-muted-foreground">{t('vet.chat.noResults')}</p>
            )}
          </div>

          <div className={cn('min-w-0', mobileView === 'list' && 'hidden lg:block')}>
            {active ? (
              <ChatThread
                conversation={active}
                role={role}
                onBack={() => { setMobileView('list'); setActiveId(null); }}
              />
            ) : (
              <Card className="hidden lg:block">
                <CardContent className="flex flex-col items-center gap-2 py-16 text-center">
                  <MessageCircle className="h-10 w-10 text-muted-foreground" />
                  <p className="text-sm text-muted-foreground">{t('vet.chat.selectConversation')}</p>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Avatar({ path }: { path: string | null | undefined }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    supabase.storage.from('vet-documents').createSignedUrl(path, 300)
      .then(({ data }) => { if (alive) setUrl(data?.signedUrl ?? null); });
    return () => { alive = false; };
  }, [path]);

  if (!url) {
    return (
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <MessageCircle className="h-4 w-4" aria-hidden />
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
  );
}

function ChatThread({
  conversation, role, onBack,
}: {
  conversation: VetConversation;
  role: 'FARM' | 'VET';
  onBack: () => void;
}) {
  const { t } = usePreferences();
  const { user } = useAuth();
  const [messages, setMessages] = useState<VetChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [attachment, setAttachment] = useState<File | null>(null);
  const [attachmentError, setAttachmentError] = useState('');
  const [activeUrl, setActiveUrl] = useState<{ path: string; url: string } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const msgs = await fetchVetChatMessages(conversation.id);
      setMessages(msgs);
      setFailed(false);
      markConversationRead(conversation.id);
    } catch {
      setFailed(true);
    }
    setLoading(false);
  }, [conversation.id]);

  useEffect(() => { setLoading(true); load(); }, [load]);

  useEffect(() => {
    const unsubscribe = subscribeVetChatMessages(conversation.id, () => load());
    return unsubscribe;
  }, [conversation.id, load]);

  useEffect(() => {
    const interval = setInterval(load, POLL_MS);
    return () => clearInterval(interval);
  }, [load]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const readIds = new Set(messages.map((m) => m.id));

  const send = async () => {
    const trimmed = body.trim();
    if (!trimmed && !attachment) return;
    setSending(true);
    setAttachmentError('');
    try {
      let att: { path: string; name: string; mime: string; size: number } | undefined;
      if (attachment) {
        att = await uploadVetChatAttachment(conversation.id, attachment);
      }
      await sendVetChatMessage({
        conversationId: conversation.id,
        body: trimmed || undefined,
        attachmentPath: att?.path,
        attachmentName: att?.name,
        attachmentMime: att?.mime,
        attachmentSize: att?.size,
      });
      setBody('');
      setAttachment(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await load();
    } catch (e) {
      setAttachmentError(e instanceof Error ? e.message : t('vet.chat.sendFailed'));
    } finally {
      setSending(false);
    }
  };

  const openAttachment = async (path: string) => {
    if (activeUrl?.path === path) {
      window.open(activeUrl.url, '_blank');
      return;
    }
    const url = await fetchVetChatAttachmentUrl(path);
    if (url) {
      setActiveUrl({ path, url });
      window.open(url, '_blank');
    }
  };

  const title = role === 'FARM'
    ? conversation.veterinarian_profiles?.full_name ?? '—'
    : conversation.farms?.name ?? '—';
  const phone = conversation.veterinarian_profiles?.phone ?? null;
  const farmName = conversation.farms?.name ?? 'the farm';

  return (
    <Card className="flex h-[560px] flex-col">
      <CardContent className="flex min-h-0 flex-1 flex-col p-0">
        {/* Header */}
        <div className="flex items-center gap-3 border-b border-border p-3">
          <Button variant="ghost" size="icon" className="h-8 w-8 lg:hidden" onClick={onBack} aria-label={t('common.back')}>
            <X className="h-4 w-4" aria-hidden />
          </Button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{title}</p>
            <p className="truncate text-xs text-muted-foreground">
              {farmName}
              {conversation.animals ? ` · ${conversation.animals.tag} ${conversation.animals.name}` : ''}
              {conversation.subject ? ` · ${conversation.subject}` : ''}
            </p>
          </div>
          {role === 'FARM' && phone && (
            <Button asChild size="sm" variant="outline" className="shrink-0">
              <a
                href={whatsappVetLink(
                  phone,
                  farmName,
                  conversation.veterinarian_profiles?.full_name ?? undefined,
                  conversation.animals?.tag,
                )}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Phone className="mr-1.5 h-4 w-4" aria-hidden />
                {t('vet.chat.whatsapp')}
              </a>
            </Button>
          )}
        </div>

        {/* Messages */}
        <div ref={scrollRef} className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
          {loading ? (
            <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : failed ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{t('vet.chat.loadFailed')}</p>
          ) : messages.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{t('vet.chat.emptyThread')}</p>
          ) : (
            <ChatHistory messages={messages} myId={user?.id ?? ''} readIds={readIds} onOpenAttachment={openAttachment} />
          )}
        </div>

        {/* Composer */}
        <div className="border-t border-border p-3">
          {attachment && (
            <div className="mb-2 flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2">
              <FileText className="h-4 w-4 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1 truncate text-xs">{attachment.name}</span>
              <button
                type="button"
                onClick={() => { setAttachment(null); if (fileInputRef.current) fileInputRef.current.value = ''; }}
                aria-label={t('common.cancel')}
              >
                <X className="h-4 w-4 text-muted-foreground" aria-hidden />
              </button>
            </div>
          )}
          {attachmentError && <p className="mb-2 text-xs text-destructive">{attachmentError}</p>}
          <div className="flex gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,application/pdf,audio/webm,audio/mpeg,audio/mp4"
              className="hidden"
              onChange={(e) => setAttachment(e.target.files?.[0] ?? null)}
            />
            <Button
              variant="outline"
              size="icon"
              className="shrink-0"
              onClick={() => fileInputRef.current?.click()}
              aria-label={t('vet.chat.attach')}
            >
              <Paperclip className="h-4 w-4" aria-hidden />
            </Button>
            <Input
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={t('vet.chat.placeholder')}
              maxLength={4000}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              aria-label={t('vet.chat.placeholder')}
            />
            <Button size="icon" className="shrink-0" onClick={send} disabled={sending || (!body.trim() && !attachment)} aria-label={t('vet.chat.send')}>
              {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
            </Button>
          </div>
          <p className="mt-1.5 text-[11px] text-muted-foreground">{t('vet.chat.storageNote')}</p>
        </div>
      </CardContent>
    </Card>
  );
}

function ChatHistory({
  messages, myId, readIds, onOpenAttachment,
}: {
  messages: VetChatMessage[];
  myId: string;
  readIds: Set<string>;
  onOpenAttachment: (path: string) => void;
}) {
  const { t } = usePreferences();
  const [attachmentUrls, setAttachmentUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    let alive = true;
    (async () => {
      const missing = messages.filter((m) => m.attachment_path && !attachmentUrls[m.attachment_path]);
      for (const m of missing) {
        const url = await fetchVetChatAttachmentUrl(m.attachment_path!);
        if (alive && url) {
          setAttachmentUrls((prev) => ({ ...prev, [m.attachment_path!]: url }));
        }
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages]);

  const groups: { label: string; items: VetChatMessage[] }[] = [];
  for (const m of messages) {
    const label = new Date(m.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const last = groups[groups.length - 1];
    if (!last || last.label !== label) groups.push({ label, items: [m] });
    else last.items.push(m);
  }

  return (
    <div className="space-y-3">
      {groups.map((g) => (
        <div key={g.label} className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="h-px flex-1 bg-border" />
            <span className="text-[11px] font-medium text-muted-foreground">{g.label}</span>
            <span className="h-px flex-1 bg-border" />
          </div>
          {g.items.map((m) => {
            const mine = m.sender_user_id === myId;
            const read = readIds.has(m.id) && mine;
            return (
              <div key={m.id} className={cn('flex', mine && 'flex-row-reverse')}>
                <div className={cn('max-w-[80%] min-w-0')}>
                  <p className={cn(
                    'rounded-xl px-3 py-2 text-sm',
                    mine ? 'bg-primary text-primary-foreground' : 'border border-border bg-background',
                  )}>
                    {m.body}
                  </p>
                  {m.attachment_path && (
                    <button
                      type="button"
                      onClick={() => onOpenAttachment(m.attachment_path!)}
                      className={cn(
                        'mt-1 flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs underline-offset-2 hover:underline',
                        mine ? 'text-primary-foreground/90' : 'text-muted-foreground',
                      )}
                    >
                      {m.attachment_mime?.startsWith('image/') ? (
                        <AttachmentThumb url={attachmentUrls[m.attachment_path]} />
                      ) : (
                        <FileText className="h-3.5 w-3.5" aria-hidden />
                      )}
                      <span className="truncate">{m.attachment_name ?? t('vet.chat.attachment')}</span>
                    </button>
                  )}
                  <div className={cn('mt-0.5 flex items-center gap-1', mine && 'justify-end')}>
                    <span className="text-[10px] text-muted-foreground">
                      {new Date(m.created_at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    {mine && (read ? <CheckCheck className="h-3 w-3 text-muted-foreground" aria-label={t('vet.chat.read')} /> : <Check className="h-3 w-3 text-muted-foreground" aria-label={t('vet.chat.sent')} />)}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function AttachmentThumb({ url }: { url?: string }) {
  if (!url) return <FileText className="h-3.5 w-3.5" aria-hidden />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className="h-6 w-6 rounded object-cover" />
  );
}
