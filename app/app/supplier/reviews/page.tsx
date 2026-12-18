'use client';

import { useEffect, useMemo, useState } from 'react';
import { Loader2, AlertTriangle, Star, MessageSquare, EyeOff, CornerDownRight } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/ui/page-header';
import { StatTile } from '@/components/ui/stat-tile';
import { EmptyState } from '@/components/ui/empty-state';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from 'sonner';
import { usePreferences } from '@/lib/preferences-context';
import { timeout } from '@/components/driver/journey';
import { useSupplier } from '@/lib/use-supplier';
import {
  fetchSupplierRatings, replyToRating, formatDate,
  type SupplierRating,
} from '@/lib/marketplace';
import { cn } from '@/lib/utils';

/** Read-only star display, sized for a table row. */
function Stars({ value }: { value: number }) {
  return (
    <span className="flex items-center gap-0.5" aria-label={String(value)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={cn(
            'h-3.5 w-3.5',
            n <= Math.round(value) ? 'fill-gold-400 text-gold-400' : 'text-muted-foreground/40'
          )}
        />
      ))}
    </span>
  );
}

type Filter = 'all' | 'unanswered' | 'low';

export default function SupplierReviewsPage() {
  const { t } = usePreferences();
  const { supplier, loading: supplierLoading, reportError } = useSupplier();

  const [ratings, setRatings] = useState<SupplierRating[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');

  const load = async () => {
    if (!supplier) return;
    setLoading(true);
    setFailed(false);
    try {
      setRatings(await timeout(fetchSupplierRatings()));
    } catch (error) {
      reportError(error);
      setFailed(true);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (supplier) load();
    else setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supplier]);

  const stats = useMemo(() => {
    const visible = ratings.filter((r) => !r.is_hidden);
    const avg = visible.length
      ? visible.reduce((sum, r) => sum + Number(r.rating), 0) / visible.length
      : null;
    const withDelivery = visible.filter((r) => r.delivery_rating != null);
    const deliveryAvg = withDelivery.length
      ? withDelivery.reduce((sum, r) => sum + Number(r.delivery_rating), 0) / withDelivery.length
      : null;
    const distribution = [5, 4, 3, 2, 1].map((star) => ({
      star,
      count: visible.filter((r) => r.rating === star).length,
    }));
    return {
      avg,
      deliveryAvg,
      distribution,
      total: visible.length,
      unanswered: visible.filter((r) => !r.supplier_reply).length,
      low: visible.filter((r) => r.rating <= 3).length,
    };
  }, [ratings]);

  const shown = useMemo(() => {
    if (filter === 'unanswered') return ratings.filter((r) => !r.supplier_reply && !r.is_hidden);
    if (filter === 'low') return ratings.filter((r) => r.rating <= 3 && !r.is_hidden);
    return ratings;
  }, [ratings, filter]);

  const sendReply = async (rating: SupplierRating) => {
    if (!replyText.trim()) {
      toast.error(t('mp.review.replyPlaceholder'));
      return;
    }
    setBusy(rating.id);
    try {
      await replyToRating(rating.id, replyText);
      toast.success(t('mp.review.replySaved'));
      setReplyingTo(null);
      setReplyText('');
      await load();
    } catch (error) {
      reportError(error);
      toast.error(t('mp.review.replyFailed'));
    }
    setBusy(null);
  };

  if (supplierLoading || loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (failed && !ratings.length) return <div className="mx-auto max-w-lg"><div role="alert" className="rounded-[20px] border border-border bg-card p-4 space-y-3"><p>{t('mp.loadFailed')}</p><Button onClick={load}>{t('mp.retry')}</Button></div></div>;

  if (!supplier) {
    return (
      <EmptyState
        icon={Star}
        title={t('mp.review.reviewsTitle')}
        description={t('mp.sup.getStartedBody')}
        bordered={false}
        className="mx-auto max-w-2xl py-12"
      />
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader title={t('mp.review.reviewsTitle')} description={t('mp.review.verifiedHint')} />

      {failed && (
        <Card className="border-danger-500/25 bg-danger-50" role="alert">
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-danger-600" aria-hidden />
            <p className="flex-1 text-sm text-danger-700">{t('mp.loadFailed')}</p>
            <Button size="sm" variant="outline" onClick={load}>{t('mp.retry')}</Button>
          </CardContent>
        </Card>
      )}

      {stats.total > 0 && (
        <div className="grid gap-4 sm:grid-cols-3">
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">{t('mp.review.average')}</p>
              <div className="mt-1 flex items-center gap-2">
                <span className="font-display text-2xl font-bold tabular-nums" data-numeric>
                  {stats.avg != null ? stats.avg.toFixed(1) : '—'}
                </span>
                {stats.avg != null && <Stars value={stats.avg} />}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {stats.total === 1
                  ? t('mp.review.countOne', { count: stats.total })
                  : t('mp.review.countMany', { count: stats.total })}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">{t('mp.review.deliveryAverage')}</p>
              <div className="mt-1 flex items-center gap-2">
                <span className="font-display text-2xl font-bold tabular-nums" data-numeric>
                  {stats.deliveryAvg != null ? stats.deliveryAvg.toFixed(1) : '—'}
                </span>
                {stats.deliveryAvg != null && <Stars value={stats.deliveryAvg} />}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-1.5 p-4">
              {stats.distribution.map((band) => (
                <div key={band.star} className="flex items-center gap-2">
                  <span className="w-3 text-xs text-muted-foreground tabular-nums" data-numeric>{band.star}</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-gold-400 transition-all"
                      style={{ width: `${stats.total ? (band.count / stats.total) * 100 : 0}%` }}
                    />
                  </div>
                  <span className="w-5 text-right text-xs text-muted-foreground tabular-nums" data-numeric>
                    {band.count}
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
        <TabsList>
          <TabsTrigger value="all">
            {t('mp.review.filterAll')} ({ratings.length})
          </TabsTrigger>
          <TabsTrigger value="unanswered">
            {t('mp.review.filterUnanswered')} ({stats.unanswered})
          </TabsTrigger>
          <TabsTrigger value="low">
            {t('mp.review.filterLow')} ({stats.low})
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {shown.length === 0 && !failed ? (
        <EmptyState
          icon={MessageSquare}
          title={ratings.length === 0 ? t('mp.review.none') : t('mp.review.emptyFiltered')}
          description={ratings.length === 0 ? t('mp.review.noneHint') : undefined}
          bordered={false}
          className="py-14"
        />
      ) : (
        <div className="space-y-3">
          {shown.map((rating) => (
            <Card key={rating.id} className={cn(rating.is_hidden && 'opacity-70')}>
              <CardContent className="space-y-3 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Stars value={rating.rating} />
                      {rating.title && <p className="text-sm font-semibold">{rating.title}</p>}
                      {rating.is_hidden && (
                        <Badge variant="neutral" className="gap-1 text-xs">
                          <EyeOff className="h-3 w-3" aria-hidden />
                          {t('mp.review.hidden')}
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t('mp.review.orderRef', { number: rating.order_number })}
                      {rating.product_name ? ` · ${rating.product_name}` : ''}
                      {' · '}
                      {t('mp.review.received', { date: formatDate(rating.created_at) })}
                    </p>
                  </div>
                  {rating.delivery_rating != null && (
                    <div className="text-right">
                      <p className="text-xs text-muted-foreground">{t('mp.review.deliveryAverage')}</p>
                      <Stars value={rating.delivery_rating} />
                    </div>
                  )}
                </div>

                {rating.comment && <p className="text-sm text-muted-foreground">{rating.comment}</p>}

                {rating.is_hidden && rating.hidden_reason && (
                  <p className="rounded-md border border-border bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">
                    {t('mp.review.hiddenReason', { reason: rating.hidden_reason })}
                  </p>
                )}

                {rating.supplier_reply ? (
                  <div className="rounded-tile border border-brand-200 bg-brand-50 px-3 py-2.5">
                    <p className="flex items-center gap-1.5 text-xs font-medium text-brand-700">
                      <CornerDownRight className="h-3 w-3" aria-hidden />
                      {t('mp.review.yourReply')}
                    </p>
                    <p className="mt-1 text-sm">{rating.supplier_reply}</p>
                    {rating.replied_at && (
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {formatDate(rating.replied_at)}
                      </p>
                    )}
                  </div>
                ) : (
                  replyingTo === rating.id ? (
                    <div className="space-y-2">
                      <Textarea
                        rows={3}
                        value={replyText}
                        maxLength={2000}
                        placeholder={t('mp.review.replyPlaceholder')}
                        onChange={(e) => setReplyText(e.target.value)}
                      />
                      <div className="flex justify-end gap-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setReplyingTo(null);
                            setReplyText('');
                          }}
                        >
                          {t('common.cancel')}
                        </Button>
                        <Button
                          size="sm"
                          disabled={busy === rating.id}
                          onClick={() => sendReply(rating)}
                        >
                          {busy === rating.id && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" aria-hidden />}
                          {t('mp.review.reply')}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setReplyingTo(rating.id);
                        setReplyText('');
                      }}
                    >
                      <CornerDownRight className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                      {t('mp.review.reply')}
                    </Button>
                  )
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

