'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Send, Loader2, MessageCircle, User, Store, Bike, Shield } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { usePreferences } from '@/lib/preferences-context';
import {
  fetchOrderChat, sendOrderChatMessage, formatDate,
  type ChatMessage,
} from '@/lib/marketplace';
import { cn } from '@/lib/utils';

const ROLE_ICONS: Record<ChatMessage['sender_role'], typeof User> = {
  BUYER: User,
  SUPPLIER: Store,
  DRIVER: Bike,
  ADMIN: Shield,
};

const POLL_MS = 5000;

export function OrderChat({ orderId }: { orderId: string }) {
  const { t } = usePreferences();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [body, setBody] = useState('');
  const [error, setError] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const orderIdRef = useRef(orderId);

  const load = useCallback(async () => {
    try {
      const msgs = await fetchOrderChat(orderIdRef.current, 100);
      setMessages(msgs);
      setError(false);
    } catch {
      setError(true);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    orderIdRef.current = orderId;
    setLoading(true);
    load();
  }, [orderId, load]);

  // Poll for new messages
  useEffect(() => {
    if (error) return;
    const interval = setInterval(load, POLL_MS);
    return () => clearInterval(interval);
  }, [load, error]);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const send = async () => {
    const trimmed = body.trim();
    if (!trimmed) return;
    setSending(true);
    try {
      await sendOrderChatMessage(orderId, trimmed);
      setBody('');
      await load();
    } catch {
      // Non-fatal
    }
    setSending(false);
  };

  if (loading) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center gap-2 py-10 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span className="text-sm">{t('mp.chat.loading')}</span>
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center gap-2 py-10 text-muted-foreground">
          <MessageCircle className="h-5 w-5" />
          <span className="text-sm">{t('mp.chat.error')}</span>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <MessageCircle className="h-4 w-4 text-primary" aria-hidden />
          {t('mp.chat.title')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div
          ref={scrollRef}
          className="max-h-80 space-y-2 overflow-y-auto rounded-lg border border-border bg-muted/20 p-3"
        >
          {messages.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{t('mp.chat.empty')}</p>
          ) : (
            messages.map((msg) => {
              const RoleIcon = ROLE_ICONS[msg.sender_role] ?? User;
              const isMine = msg.sender_user_id === 'me';
              return (
                <div
                  key={msg.message_id}
                  className={cn('flex gap-2', isMine && 'flex-row-reverse')}
                >
                  <div className={cn(
                    'flex h-7 w-7 shrink-0 items-center justify-center rounded-full',
                    msg.sender_role === 'BUYER' && 'bg-blue-100 text-blue-700',
                    msg.sender_role === 'SUPPLIER' && 'bg-green-100 text-green-700',
                    msg.sender_role === 'DRIVER' && 'bg-amber-100 text-amber-700',
                    msg.sender_role === 'ADMIN' && 'bg-purple-100 text-purple-700',
                  )}>
                    <RoleIcon className="h-3.5 w-3.5" aria-hidden />
                  </div>
                  <div className={cn('min-w-0 max-w-[80%]')}>
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-xs font-medium">{msg.sender_name}</span>
                      <span className="text-[10px] text-muted-foreground">
                        {formatDate(msg.created_at)}
                      </span>
                    </div>
                    <p className={cn(
                      'mt-0.5 rounded-lg px-2.5 py-1.5 text-sm',
                      isMine
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-background border border-border'
                    )}>
                      {msg.body}
                    </p>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="flex gap-2">
          <Input
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={t('mp.chat.placeholder')}
            maxLength={1000}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            aria-label={t('mp.chat.placeholder')}
          />
          <Button size="icon" onClick={send} disabled={sending || !body.trim()} aria-label={t('mp.chat.send')}>
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
