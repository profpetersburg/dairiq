'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Loader2, Send, Mail, MessageSquare, CheckCircle2, XCircle, MinusCircle, RefreshCw,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';
import { usePreferences } from '@/lib/preferences-context';

type Channel = 'SMS' | 'EMAIL';

type TestRow = {
  id: string;
  channel: Channel;
  recipient_address: string;
  status: 'SENT' | 'FAILED' | 'SKIPPED';
  provider: string | null;
  provider_ref: string | null;
  error: string | null;
  created_at: string;
};

type Result = {
  status: 'SENT' | 'FAILED' | 'SKIPPED';
  provider: string | null;
  error: string | null;
  to: string;
};

const statusIcon = {
  SENT: CheckCircle2,
  FAILED: XCircle,
  SKIPPED: MinusCircle,
} as const;

const statusTone: Record<TestRow['status'], string> = {
  SENT: 'text-success',
  FAILED: 'text-destructive',
  SKIPPED: 'text-warning',
};

export default function MessageTester() {
  const { t } = usePreferences();
  const [channel, setChannel] = useState<Channel>('SMS');
  const [recipient, setRecipient] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [history, setHistory] = useState<TestRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    const { data, error } = await supabase.rpc('admin_message_test_log', { p_limit: 15 });
    if (error) {
      console.error('Message test log error:', error.message);
      setHistory([]);
    } else {
      setHistory((data || []) as TestRow[]);
    }
    setHistoryLoading(false);
  }, []);

  useEffect(() => { loadHistory(); }, [loadHistory]);

  const send = async () => {
    if (!recipient.trim() || !message.trim()) {
      toast.error(t('platform.msgTest.missing'));
      return;
    }

    setSending(true);
    setResult(null);

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        toast.error(t('platform.msgTest.notSignedIn'));
        return;
      }

      const response = await fetch(
        `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/admin-test-message`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.access_token}`,
            apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
          },
          body: JSON.stringify({ channel, recipient: recipient.trim(), message: message.trim() }),
        },
      );

      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload) {
        const detail = payload?.error || `Request failed (${response.status})`;
        setResult({ status: 'FAILED', provider: null, error: detail, to: recipient.trim() });
        toast.error(detail);
        return;
      }

      // A 200 response still carries a per-attempt outcome — SKIPPED and FAILED are
      // reported here rather than as an HTTP error, so both fields are checked.
      setResult({
        status: payload.status,
        provider: payload.provider ?? null,
        error: payload.error ?? null,
        to: payload.to ?? recipient.trim(),
      });

      if (payload.status === 'SENT') {
        toast.success(t('platform.msgTest.sent', { to: payload.to }));
      } else if (payload.status === 'SKIPPED') {
        toast.warning(payload.error || t('platform.msgTest.skipped'));
      } else {
        toast.error(payload.error || t('platform.msgTest.failed'));
      }
      loadHistory();
    } catch (err) {
      const detail = (err as Error).message;
      setResult({ status: 'FAILED', provider: null, error: detail, to: recipient.trim() });
      toast.error(t('platform.msgTest.failed'));
    } finally {
      setSending(false);
    }
  };

  const ResultIcon = result ? statusIcon[result.status] : null;

  return (
    <div className="space-y-3">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Send className="h-4 w-4 text-primary" />
            {t('platform.msgTest.title')}
          </CardTitle>
          <CardDescription>{t('platform.msgTest.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(['SMS', 'EMAIL'] as Channel[]).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => { setChannel(option); setResult(null); }}
                aria-pressed={channel === option}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${
                  channel === option
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border text-muted-foreground hover:bg-muted'
                }`}
              >
                {option === 'SMS' ? <MessageSquare className="h-3.5 w-3.5" /> : <Mail className="h-3.5 w-3.5" />}
                {t(option === 'SMS' ? 'platform.msgTest.channelSms' : 'platform.msgTest.channelEmail')}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="msg-test-recipient">
              {t(channel === 'SMS' ? 'platform.msgTest.phone' : 'platform.msgTest.email')}
            </Label>
            <Input
              id="msg-test-recipient"
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder={channel === 'SMS' ? '0712 345 678' : 'you@example.com'}
              autoComplete="off"
            />
            {channel === 'SMS' && (
              <p className="text-xs text-muted-foreground">{t('platform.msgTest.phoneHint')}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="msg-test-body">{t('platform.msgTest.message')}</Label>
            <Textarea
              id="msg-test-body"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={3}
              placeholder={t('platform.msgTest.messagePlaceholder')}
            />
          </div>

          <div className="flex items-center gap-3">
            <Button onClick={send} disabled={sending}>
              {sending ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Send className="h-4 w-4 mr-1.5" />}
              {sending ? t('platform.msgTest.sending') : t('platform.msgTest.send')}
            </Button>
            <p className="text-xs text-muted-foreground">{t('platform.msgTest.rateHint')}</p>
          </div>

          {result && ResultIcon && (
            <div
              className={`flex items-start gap-2 rounded-lg border px-3 py-2 ${
                result.status === 'SENT'
                  ? 'border-success/30 bg-success/5'
                  : result.status === 'SKIPPED'
                    ? 'border-warning/30 bg-warning/5'
                    : 'border-destructive/30 bg-destructive/5'
              }`}
            >
              <ResultIcon className={`h-4 w-4 mt-0.5 shrink-0 ${statusTone[result.status]}`} />
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-medium">
                  {t(`platform.msgTest.result.${result.status}` as const, { to: result.to })}
                </p>
                {result.provider && (
                  <p className="text-xs text-muted-foreground">
                    {t('platform.msgTest.result.via', { provider: result.provider })}
                  </p>
                )}
                {result.error && (
                  <p className="text-xs text-muted-foreground break-words">{result.error}</p>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="text-base">{t('platform.msgTest.historyTitle')}</CardTitle>
            <CardDescription>{t('platform.msgTest.historySubtitle')}</CardDescription>
          </div>
          <Button variant="ghost" size="sm" onClick={loadHistory} disabled={historyLoading}>
            <RefreshCw className={`h-3.5 w-3.5 ${historyLoading ? 'animate-spin' : ''}`} />
          </Button>
        </CardHeader>
        <CardContent>
          {historyLoading ? (
            <div className="space-y-2">
              {[...Array(2)].map((_, i) => <div key={i} className="h-12 rounded-lg bg-muted animate-pulse" />)}
            </div>
          ) : history.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{t('platform.msgTest.historyEmpty')}</p>
          ) : (
            <div className="divide-y">
              {history.map((row) => {
                const Icon = statusIcon[row.status];
                return (
                  <div key={row.id} className="flex items-start justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="text-xs shrink-0">
                          {t(row.channel === 'SMS' ? 'platform.msgTest.channelSms' : 'platform.msgTest.channelEmail')}
                        </Badge>
                        <span className="text-sm truncate">{row.recipient_address}</span>
                      </div>
                      {row.error && (
                        <p className="text-xs text-muted-foreground mt-0.5 break-words">{row.error}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Icon className={`h-3.5 w-3.5 ${statusTone[row.status]}`} />
                      <span className="text-xs text-muted-foreground">
                        {new Date(row.created_at).toLocaleString()}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
