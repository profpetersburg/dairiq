'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle, ChevronDown, Loader2, RotateCcw, Trash2, ArrowUpRight,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { usePreferences } from '@/lib/preferences-context';
import {
  fetchMarketplaceAttentionItems, retryMarketplaceNotification,
  discardMarketplaceNotification, retryAllFailedNotifications, formatDate,
  type AttentionKind, type AttentionLinkHint, type MarketplaceAttentionItem,
} from '@/lib/marketplace';
import { cn } from '@/lib/utils';

type Props = {
  kind: AttentionKind;
  label: string;
  count: number;
  tone: 'warning' | 'danger';
  onNavigate: (hint: AttentionLinkHint) => void;
};

/**
 * One line of the "Needs attention" panel. Collapsed it is the count; expanded it lists
 * the actual records, each linking to the screen that resolves it. The notification queue
 * can also be cleared from here, because that is the one kind whose fix is an in-place
 * action rather than a visit to another screen.
 */
export default function AttentionPanel({ kind, label, count, tone, onNavigate }: Props) {
  const { t } = usePreferences();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<MarketplaceAttentionItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [retryingAll, setRetryingAll] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      setItems(await fetchMarketplaceAttentionItems(kind));
    } catch {
      setFailed(true);
      setItems(null);
    }
    setLoading(false);
  }, [kind]);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const danger = tone === 'danger';
  const isQueue = kind === 'notif_backlog' || kind === 'notif_failed';

  const act = async (id: string, action: 'retry' | 'discard') => {
    setBusy(id);
    try {
      if (action === 'retry') {
        await retryMarketplaceNotification(id);
        toast.success(t('mp.rep.notifRetried'));
      } else {
        await discardMarketplaceNotification(id);
        toast.success(t('mp.rep.notifDiscarded'));
      }
      await load();
    } catch {
      toast.error(t('mp.rep.actionFailed'));
    }
    setBusy(null);
  };

  const retryAll = async () => {
    setRetryingAll(true);
    try {
      const n = await retryAllFailedNotifications();
      toast.success(t('mp.rep.notifRetryAllDone', { count: n }));
      await load();
    } catch {
      toast.error(t('mp.rep.actionFailed'));
    }
    setRetryingAll(false);
  };

  return (
    <div
      className={cn(
        'overflow-hidden rounded-lg border transition-colors',
        danger ? 'border-destructive/30 bg-destructive/5' : 'border-warning/30 bg-warning/5'
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors hover:bg-black/[0.03]"
      >
        <span className="flex min-w-0 items-center gap-2">
          <ChevronDown
            className={cn(
              'h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200',
              open && 'rotate-180'
            )}
            aria-hidden
          />
          <span className="truncate text-sm">{label}</span>
        </span>
        <Badge
          variant="outline"
          className={cn(
            'shrink-0 tabular-nums',
            danger ? 'border-destructive/30 text-destructive' : 'border-warning/30 text-warning'
          )}
        >
          {count}
        </Badge>
      </button>

      {open && (
        <div className="border-t border-border/60 px-3 py-2.5">
          {loading ? (
            <div className="flex items-center justify-center py-4">
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            </div>
          ) : failed ? (
            <div className="flex items-center gap-2 py-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" aria-hidden />
              <p className="flex-1 text-xs text-destructive">{t('mp.rep.itemsFailed')}</p>
              <Button size="sm" variant="outline" onClick={load}>{t('mp.retry')}</Button>
            </div>
          ) : !items || items.length === 0 ? (
            <p className="py-2 text-xs text-muted-foreground">{t('mp.rep.itemsEmpty')}</p>
          ) : (
            <div className="space-y-2">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background px-2.5 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{item.title}</p>
                    <p className="truncate text-xs text-muted-foreground">{item.subtitle}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{item.detail}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground/80">
                      {formatDate(item.created_at)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {isQueue && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => act(item.id, 'retry')}
                          disabled={busy === item.id}
                        >
                          {busy === item.id ? (
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                          )}
                          {t('mp.rep.notifRetry')}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive"
                          onClick={() => act(item.id, 'discard')}
                          disabled={busy === item.id}
                          aria-label={t('mp.rep.notifDiscard')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => onNavigate(item.link_hint)}
                    >
                      {t('mp.rep.openItem')}
                      <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}

              {count > items.length && (
                <p className="pt-1 text-[11px] text-muted-foreground">
                  {t('mp.rep.andMore', { count: items.length })}
                </p>
              )}

              {kind === 'notif_failed' && (
                <div className="flex justify-end pt-1">
                  <Button size="sm" variant="outline" onClick={retryAll} disabled={retryingAll}>
                    {retryingAll ? (
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                    )}
                    {t('mp.rep.notifRetryAll')}
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
