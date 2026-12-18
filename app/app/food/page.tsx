'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  Plus, Wheat, Loader2, TrendingDown, Package, AlertTriangle,
  Pencil, Trash2, Save, ArrowDownCircle, ArrowUpCircle,
  ClipboardList, Calculator, Beaker, Play,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/ui/page-header';
import { StatTile } from '@/components/ui/stat-tile';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { supabase } from '@/lib/supabase';
import { useFarm } from '@/lib/farm-context';
import { logAudit } from '@/lib/validation';
import { sendFarmAlert } from '@/lib/alerts';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { Switch } from '@/components/ui/switch';
import { usePreferences } from '@/lib/preferences-context';
import { useFarmToday } from '@/lib/use-farm-today';
import { calendarDays } from '@/lib/farm-date';

type FeedItem = {
  id: string;
  name: string;
  category: string;
  unit: string;
  current_stock: number;
  reorder_level: number;
  cost_per_unit: number;
  notes: string;
  updated_at: string;
};

type FeedTransaction = {
  id: string;
  feed_inventory_id: string;
  type: string;
  quantity: number;
  date: string;
  notes: string;
  created_at: string;
};

type RationPlan = {
  id: string;
  name: string;
  description: string;
  target_group: string;
  daily_feed_cost: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

type RationComponent = {
  id: string;
  ration_plan_id: string;
  feed_inventory_id: string;
  quantity_per_day: number;
  unit: string;
  feed_name?: string;
  feed_category?: string;
  cost_per_unit?: number;
};

const feedCategories = ['Concentrate', 'Forage', 'Mineral', 'Supplement', 'Other'];
const feedUnits = ['kg', 'bags', 'bales', 'litres', 'tons'];
const targetGroups = ['Lactating', 'Dry', 'In-calf', 'Heifer', 'Calf', 'Bull', 'All'];

export default function FoodPage() {
  const { t } = usePreferences();
  const { farm } = useFarm();
  const today = useFarmToday(farm?.timezone);
  const [feedItems, setFeedItems] = useState<FeedItem[]>([]);
  const [transactions, setTransactions] = useState<FeedTransaction[]>([]);
  const [rationPlans, setRationPlans] = useState<RationPlan[]>([]);
  const [rationComponents, setRationComponents] = useState<RationComponent[]>([]);
  const [loading, setLoading] = useState(true);
  const [rationRevision, setRationRevision] = useState(0);
  const [tab, setTab] = useState<'inventory' | 'transactions' | 'rations' | 'automation'>('inventory');
  const [addFeedOpen, setAddFeedOpen] = useState(false);
  const [editFeed, setEditFeed] = useState<FeedItem | null>(null);
  const [deleteFeed, setDeleteFeed] = useState<FeedItem | null>(null);
  const [restockFeed, setRestockFeed] = useState<FeedItem | null>(null);
  const [consumeFeed, setConsumeFeed] = useState<FeedItem | null>(null);
  const [editTxn, setEditTxn] = useState<FeedTransaction | null>(null);
  const [deleteTxn, setDeleteTxn] = useState<FeedTransaction | null>(null);
  const [addPlanOpen, setAddPlanOpen] = useState(false);
  const [editPlan, setEditPlan] = useState<RationPlan | null>(null);
  const [deletePlan, setDeletePlan] = useState<RationPlan | null>(null);
  const [managePlan, setManagePlan] = useState<RationPlan | null>(null);

  const fetchAll = useCallback(async () => {
    if (!farm) return;
    setLoading(true);
    const [feedRes, txnRes, planRes, compRes] = await Promise.all([
      supabase.from('feed_inventory').select('*').eq('farm_id', farm.id).order('name'),
      supabase.from('feed_transactions').select('*').eq('farm_id', farm.id).order('date', { ascending: false }).limit(50),
      supabase.from('ration_plans').select('*').eq('farm_id', farm.id).order('created_at', { ascending: false }),
      supabase.from('ration_components').select('*').eq('farm_id', farm.id).order('created_at', { ascending: true }),
    ]);
    if (feedRes.error) console.error('Feed inventory error:', feedRes.error.message);
    if (txnRes.error) console.error('Feed transactions error:', txnRes.error.message);
    if (planRes.error) console.error('Ration plans error:', planRes.error.message);
    if (compRes.error) console.error('Ration components error:', compRes.error.message);
    setFeedItems(feedRes.data || []);
    setTransactions(txnRes.data || []);
    setRationPlans(planRes.data || []);
    setRationComponents(compRes.data || []);
    setRationRevision((value) => value + 1);
    setLoading(false);
  }, [farm]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  if (!farm) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <Wheat className="h-12 w-12 text-muted-foreground mb-4" />
        <p className="text-muted-foreground">{t('food.noFarmBody')}</p>
      </div>
    );
  }

  const lowStockItems = feedItems.filter((f) => f.reorder_level > 0 && f.current_stock <= f.reorder_level);
  const totalFeedValue = feedItems.reduce((s, f) => s + (Number(f.current_stock) * Number(f.cost_per_unit)), 0);
  const cur = farm.currency;

  // Seven-day activity is based only on recorded feed transactions.
  const feedActivity = calendarDays(today, 7).map((key) => {
    const day = new Date(key + 'T00:00:00Z');
    const dayTransactions = transactions.filter((transaction) => transaction.date === key);
    return {
      key,
      label: day.toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' }),
      movements: dayTransactions.length,
      restocks: dayTransactions.filter((transaction) => transaction.type === 'RESTOCK').length,
      consumption: dayTransactions.filter((transaction) => transaction.type !== 'RESTOCK').length,
    };
  });
  const maxFeedMovements = Math.max(1, ...feedActivity.map((day) => day.movements));
  const totalFeedMovements = feedActivity.reduce((sum, day) => sum + day.movements, 0);

  const componentsByPlan = (planId: string) =>
    rationComponents
      .filter((c) => c.ration_plan_id === planId)
      .map((c) => {
        const feed = feedItems.find((f) => f.id === c.feed_inventory_id);
        return {
          ...c,
          feed_name: feed?.name || t('food.unknown'),
          feed_category: feed?.category || '',
          cost_per_unit: feed?.cost_per_unit || 0,
        };
      });

  return (
    <div className="space-y-4 max-w-shell mx-auto">
      <PageHeader
        title={t('food.title')}
        description={t('food.subtitle')}
        actions={
          <>
            {tab === 'inventory' && (
              <Button onClick={() => setAddFeedOpen(true)}>
                <Plus className="h-4 w-4 mr-1.5" aria-hidden />{t('food.addFeed')}
              </Button>
            )}
            {tab === 'rations' && (
              <Button onClick={() => setAddPlanOpen(true)}>
                <Plus className="h-4 w-4 mr-1.5" aria-hidden />{t('food.newPlan')}
              </Button>
            )}
          </>
        }
      />

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label={t('food.stat.feedTypes')} value={feedItems.length} icon={Package} tone="primary" />
        <StatTile label={t('food.stat.lowStock')} value={lowStockItems.length} icon={TrendingDown} tone="danger" />
        <StatTile label={t('food.stat.inventoryValue')} value={`${cur} ${totalFeedValue.toLocaleString()}`} icon={Wheat} tone="accent" />
        <StatTile label={t('food.stat.rationPlans')} value={rationPlans.length} icon={ClipboardList} tone="info" />
      </div>

      {/* Feed activity dashboard — a single trend view, separate from the inventory list. */}
      <Card className="overflow-hidden rounded-2xl border-border/80">
        <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0 pb-2">
          <div className="min-w-0">
            <CardTitle className="text-base">Feed activity</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">Recorded stock movements · last 7 days</p>
          </div>
          <Badge variant="secondary" className="shrink-0">{totalFeedMovements} movements</Badge>
        </CardHeader>
        <CardContent className="pt-3">
          {loading ? (
            <div className="h-36 animate-pulse rounded-xl bg-muted" />
          ) : totalFeedMovements === 0 ? (
            <div className="flex h-36 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/20 px-4 text-center">
              <ClipboardList className="mb-2 h-6 w-6 text-muted-foreground" aria-hidden />
              <p className="text-sm font-medium">No feed activity recorded this week</p>
              <p className="mt-1 text-xs text-muted-foreground">Restocks and feed consumption will appear here when recorded.</p>
            </div>
          ) : (
            <div className="grid grid-cols-7 items-end gap-2">
              {feedActivity.map((day) => (
                <div key={day.key} className="flex min-w-0 flex-col items-center gap-2">
                  <span className="text-xs font-medium tabular-nums text-foreground">{day.movements || ''}</span>
                  <div className="flex h-24 w-full items-end justify-center rounded-md bg-muted/50 px-1">
                    <div
                      className="w-full max-w-8 rounded-t-md bg-primary transition-all"
                      style={{ height: day.movements ? `${Math.max(8, (day.movements / maxFeedMovements) * 100)}%` : '0%' }}
                      title={`${day.movements} movements · ${day.restocks} restocks · ${day.consumption} consumption records`}
                      role="img"
                      aria-label={`${day.label}: ${day.movements} recorded movements`}
                    />
                  </div>
                  <span className="text-[11px] text-muted-foreground">{day.label}</span>
                </div>
              ))}
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border/70 pt-3 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-primary" />Recorded movements</span>
            <span>{feedActivity.reduce((sum, day) => sum + day.restocks, 0)} restocks</span>
            <span>{feedActivity.reduce((sum, day) => sum + day.consumption, 0)} consumption records</span>
          </div>
        </CardContent>
      </Card>

      {/* Tabs */}
      <div className="flex gap-1.5 overflow-x-auto rounded-xl bg-muted/60 p-1" role="tablist" aria-label={t('food.title')}>
        {(['inventory', 'transactions', 'rations', 'automation'] as const).map((tabKey) => (
          <button
            key={tabKey}
            role="tab"
            aria-selected={tab === tabKey}
            onClick={() => setTab(tabKey)}
            className={cn(
              'min-h-touch shrink-0 rounded-lg px-4 text-sm font-medium capitalize transition-colors',
              tab === tabKey ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:bg-card/60 hover:text-foreground'
            )}
          >
            {tabKey === 'automation' ? 'Automation' : t(`food.tab.${tabKey}`)}
          </button>
        ))}
      </div>

      {tab === 'inventory' && (
        <div className="space-y-3">
          {loading ? (
            <div className="space-y-2">
              {[...Array(3)].map((_, i) => <div key={i} className="h-20 rounded-lg bg-muted animate-pulse" />)}
            </div>
          ) : feedItems.length === 0 ? (
            <EmptyState icon={Wheat} title={t('food.emptyInventory')} bordered={false} className="py-12" />
          ) : (
            feedItems.map((f) => {
              const isLow = f.reorder_level > 0 && f.current_stock <= f.reorder_level;
              const stockPct = f.reorder_level > 0
                ? Math.min(100, (Number(f.current_stock) / (Number(f.reorder_level) * 2)) * 100)
                : 100;
              return (
                <Card key={f.id} className="rounded-2xl border-border/80 p-4 transition-shadow hover:shadow-sm">
                  <div className="flex flex-col items-start justify-between gap-4 sm:flex-row">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-medium">{f.name}</p>
                        <Badge variant="secondary" className="text-xs">{t(`food.category.${f.category}`, f.category)}</Badge>
                        {isLow && (
                          <Badge variant="warning" className="text-xs">
                            <AlertTriangle className="h-3 w-3 mr-0.5" aria-hidden />{t('food.badge.lowStock')}
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-4 mt-2">
                        <span className="text-sm">
                          <span className="font-semibold">{Number(f.current_stock).toFixed(1)}</span> {f.unit}
                        </span>
                        {f.reorder_level > 0 && (
                          <span className="text-xs text-muted-foreground">{t('food.reorderAt', { level: f.reorder_level, unit: f.unit })}</span>
                        )}
                        {f.cost_per_unit > 0 && (
                          <span className="text-xs text-muted-foreground">{cur} {Number(f.cost_per_unit).toFixed(0)}/{f.unit}</span>
                        )}
                      </div>
                      {f.reorder_level > 0 && (
                        <div className="mt-2 h-1.5 rounded-full bg-muted overflow-hidden">
                          <div
                            className={cn('h-full rounded-full transition-all', isLow ? 'bg-warning' : 'bg-primary')}
                            style={{ width: `${stockPct}%` }}
                          />
                        </div>
                      )}
                    </div>
                    <div className="flex w-full flex-wrap items-center justify-end gap-1 sm:w-auto sm:shrink-0">
                      <Button variant="outline" size="sm" onClick={() => setRestockFeed(f)}>
                        <ArrowUpCircle className="h-3.5 w-3.5 mr-1" />{t('food.restock')}
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => setConsumeFeed(f)}>
                        <ArrowDownCircle className="h-3.5 w-3.5 mr-1" />{t('food.consume')}
                      </Button>
                      <button onClick={() => setEditFeed(f)} aria-label={t('common.edit')} className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-primary">
                        <Pencil className="h-3.5 w-3.5" aria-hidden />
                      </button>
                      <button onClick={() => setDeleteFeed(f)} aria-label={t('common.delete')} className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-danger-50 hover:text-danger-700">
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    </div>
                  </div>
                </Card>
              );
            })
          )}
        </div>
      )}

      {tab === 'transactions' && (
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            {loading ? (
              <div className="space-y-2 p-4">
                {[...Array(4)].map((_, i) => <div key={i} className="h-14 rounded-lg bg-muted animate-pulse" />)}
              </div>
            ) : transactions.length === 0 ? (
              <EmptyState icon={Wheat} title={t('food.emptyTransactions')} bordered={false} className="py-16" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/50">
                      <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">{t('common.date')}</th>
                      <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">{t('food.col.feed')}</th>
                      <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">{t('food.col.type')}</th>
                      <th className="text-right px-4 py-2.5 font-medium text-muted-foreground">{t('food.col.quantity')}</th>
                      <th className="text-left px-4 py-2.5 font-medium text-muted-foreground hidden sm:table-cell">{t('common.notes')}</th>
                      <th className="px-4 py-2.5"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {transactions.map((txn) => {
                      const feedName = feedItems.find((f) => f.id === txn.feed_inventory_id)?.name || t('food.unknown');
                      return (
                        <tr key={txn.id} className="border-b border-border/50 hover:bg-muted/30">
                          <td className="px-4 py-2.5 text-muted-foreground">{txn.date}</td>
                          <td className="px-4 py-2.5 font-medium">{feedName}</td>
                          <td className="px-4 py-2.5">
                            <Badge variant={txn.type === 'RESTOCK' ? 'default' : 'secondary'} className="text-xs">
                              {txn.type === 'RESTOCK' ? t('food.txn.restock') : t('food.txn.consumed')}
                            </Badge>
                          </td>
                          <td className="px-4 py-2.5 text-right font-semibold">
                            {txn.type === 'RESTOCK' ? '+' : '-'}{Number(txn.quantity).toFixed(1)}
                          </td>
                          <td className="px-4 py-2.5 text-muted-foreground hidden sm:table-cell">{txn.notes || '—'}</td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <button onClick={() => setEditTxn(txn)} aria-label={t('common.edit')} className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-primary">
                              <Pencil className="h-3.5 w-3.5" aria-hidden />
                            </button>
                            <button onClick={() => setDeleteTxn(txn)} aria-label={t('common.delete')} className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-danger-50 hover:text-danger-700">
                              <Trash2 className="h-3.5 w-3.5" aria-hidden />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {tab === 'automation' && <FeedAutomationPanel key={farm.id} farmId={farm.id} currency={cur} />}

      {tab === 'rations' && (
        <div className="space-y-3">
          <FeedAutomationPanel key={farm.id} farmId={farm.id} currency={cur} revision={rationRevision} previewOnly />
          <Card className="rounded-2xl">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Actual stock deductions</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <p className="text-sm text-muted-foreground">Only recorded consumption transactions reduce stock. Ration plans and the daily preview do not post any consumption.</p>
              <Button variant="outline" size="sm" onClick={() => setTab('transactions')}>View recorded stock movements</Button>
            </CardContent>
          </Card>
          <h2 className="text-sm font-semibold">Ration plan library</h2>
          {loading ? (
            <div className="space-y-2">
              {[...Array(2)].map((_, i) => <div key={i} className="h-28 rounded-lg bg-muted animate-pulse" />)}
            </div>
          ) : rationPlans.length === 0 ? (
            <EmptyState icon={ClipboardList} title={t('food.emptyRations')} bordered={false} className="py-12" />
          ) : (
            rationPlans.map((plan) => {
              const components = componentsByPlan(plan.id);
              const dailyCost = Number(plan.daily_feed_cost) || 0;
              return (
                <Card key={plan.id} className="rounded-2xl border-border/80 p-4 transition-shadow hover:shadow-sm">
                  <div className="flex flex-col items-start justify-between gap-4 sm:flex-row">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-medium">{plan.name}</p>
                        <Badge variant="secondary" className="text-xs">{t(`food.group.${plan.target_group}`, plan.target_group)}</Badge>
                        {!plan.is_active && (
                          <Badge variant="outline" className="text-xs text-muted-foreground">{t('food.inactive')}</Badge>
                        )}
                      </div>
                      {plan.description && (
                        <p className="text-sm text-muted-foreground mt-1">{plan.description}</p>
                      )}
                      <div className="flex items-center gap-4 mt-2">
                        <span className="text-sm">
                          <span className="text-muted-foreground">{t('food.costPerCowDay')}</span>
                          <span className="font-semibold">{cur} {dailyCost.toFixed(2)}</span>
                        </span>
                        <span className="text-sm">
                          <span className="text-muted-foreground">{t('food.components')}</span>
                          <span className="font-semibold">{components.length}</span>
                        </span>
                      </div>
                      {components.length > 0 && (
                        <div className="mt-3 space-y-1">
                          {components.map((c) => (
                            <div key={c.id} className="flex items-center justify-between text-xs text-muted-foreground bg-muted/40 rounded-md px-3 py-1.5">
                              <span>{c.feed_name}</span>
                              <span>{t('food.componentLine', { qty: Number(c.quantity_per_day).toFixed(1), unit: c.unit, currency: cur, cost: Number(c.cost_per_unit || 0).toFixed(0), lineCost: (Number(c.quantity_per_day) * Number(c.cost_per_unit || 0)).toFixed(2) })}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex w-full flex-wrap items-center justify-end gap-1 sm:w-auto sm:shrink-0">
                      <Button variant="outline" size="sm" onClick={() => setManagePlan(plan)}>
                        <Beaker className="h-3.5 w-3.5 mr-1" />{t('food.componentsBtn')}
                      </Button>
                      <button onClick={() => setEditPlan(plan)} aria-label={t('common.edit')} className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-primary">
                        <Pencil className="h-3.5 w-3.5" aria-hidden />
                      </button>
                      <button onClick={() => setDeletePlan(plan)} aria-label={t('common.delete')} className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-danger-50 hover:text-danger-700">
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    </div>
                  </div>
                </Card>
              );
            })
          )}
        </div>
      )}

      {/* Add Feed Dialog */}
      <Dialog open={addFeedOpen} onOpenChange={setAddFeedOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t('food.addFeedTitle')}</DialogTitle></DialogHeader>
          <AddFeedDialog farmId={farm.id} onAdded={() => { setAddFeedOpen(false); fetchAll(); }} />
        </DialogContent>
      </Dialog>

      {/* Edit Feed Dialog */}
      <Dialog open={!!editFeed} onOpenChange={(open) => !open && setEditFeed(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t('food.editFeedTitle')}</DialogTitle></DialogHeader>
          {editFeed && <EditFeedDialog feed={editFeed} farmId={farm.id} onSaved={() => { setEditFeed(null); fetchAll(); }} />}
        </DialogContent>
      </Dialog>

      {/* Restock Dialog */}
      <Dialog open={!!restockFeed} onOpenChange={(open) => !open && setRestockFeed(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t('food.restockTitle', { name: restockFeed?.name ?? '' })}</DialogTitle></DialogHeader>
          {restockFeed && (
            <TransactionDialog
              feed={restockFeed} farmId={farm.id} type="RESTOCK"
              onSaved={() => { setRestockFeed(null); fetchAll(); }}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Consume Dialog */}
      <Dialog open={!!consumeFeed} onOpenChange={(open) => !open && setConsumeFeed(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t('food.consumeTitle', { name: consumeFeed?.name ?? '' })}</DialogTitle></DialogHeader>
          {consumeFeed && (
            <TransactionDialog
              feed={consumeFeed} farmId={farm.id} type="CONSUME"
              onSaved={() => { setConsumeFeed(null); fetchAll(); }}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Delete Feed Confirmation */}
      <Dialog open={!!deleteFeed} onOpenChange={(open) => !open && setDeleteFeed(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t('food.deleteFeedTitle')}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            {t('food.deleteFeedBody', { name: deleteFeed?.name ?? '' })}
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setDeleteFeed(null)}>{t('common.cancel')}</Button>
            <Button variant="destructive" onClick={async () => {
              if (!deleteFeed) return;
              const { error } = await supabase.from('feed_inventory').delete().eq('id', deleteFeed.id);
              if (error) { toast.error(t('food.deleteFailed', { message: error.message })); return; }
              await logAudit({ farmId: farm.id, tableName: 'feed_inventory', recordId: deleteFeed.id, action: 'DELETE', previousValue: { ...deleteFeed } });
              setDeleteFeed(null);
              fetchAll();
            }}>
              <Trash2 className="h-4 w-4 mr-1.5" /> {t('common.delete')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit Transaction Dialog */}
      <Dialog open={!!editTxn} onOpenChange={(open) => !open && setEditTxn(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t('food.editTxnTitle')}</DialogTitle></DialogHeader>
          {editTxn && (
            <EditTxnDialog
              txn={editTxn} feedItems={feedItems} farmId={farm.id}
              onSaved={() => { setEditTxn(null); fetchAll(); }}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Delete Transaction Confirmation */}
      <Dialog open={!!deleteTxn} onOpenChange={(open) => !open && setDeleteTxn(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t('food.deleteTxnTitle')}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            {t('food.deleteTxnBody', { type: deleteTxn?.type === 'RESTOCK' ? t('food.txn.restockLower') : t('food.txn.consumptionLower') })}
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setDeleteTxn(null)}>{t('common.cancel')}</Button>
            <Button variant="destructive" onClick={async () => {
              if (!deleteTxn) return;
              const { error } = await supabase.from('feed_transactions').delete().eq('id', deleteTxn.id);
              if (error) { toast.error(t('food.deleteFailed', { message: error.message })); return; }
              await logAudit({ farmId: farm.id, tableName: 'feed_transactions', recordId: deleteTxn.id, action: 'DELETE', previousValue: { ...deleteTxn } });
              setDeleteTxn(null);
              fetchAll();
            }}>
              <Trash2 className="h-4 w-4 mr-1.5" /> {t('common.delete')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Add Ration Plan Dialog */}
      <Dialog open={addPlanOpen} onOpenChange={setAddPlanOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t('food.newPlanTitle')}</DialogTitle></DialogHeader>
          <AddPlanDialog farmId={farm.id} onAdded={() => { setAddPlanOpen(false); fetchAll(); }} />
        </DialogContent>
      </Dialog>

      {/* Edit Ration Plan Dialog */}
      <Dialog open={!!editPlan} onOpenChange={(open) => !open && setEditPlan(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t('food.editPlanTitle')}</DialogTitle></DialogHeader>
          {editPlan && <EditPlanDialog plan={editPlan} farmId={farm.id} onSaved={() => { setEditPlan(null); fetchAll(); }} />}
        </DialogContent>
      </Dialog>

      {/* Delete Ration Plan Confirmation */}
      <Dialog open={!!deletePlan} onOpenChange={(open) => !open && setDeletePlan(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t('food.deletePlanTitle')}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            {t('food.deletePlanBody', { name: deletePlan?.name ?? '' })}
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setDeletePlan(null)}>{t('common.cancel')}</Button>
            <Button variant="destructive" onClick={async () => {
              if (!deletePlan) return;
              const { error } = await supabase.from('ration_plans').delete().eq('id', deletePlan.id);
              if (error) { toast.error(t('food.deleteFailed', { message: error.message })); return; }
              await logAudit({ farmId: farm.id, tableName: 'ration_plans', recordId: deletePlan.id, action: 'DELETE', previousValue: { ...deletePlan } });
              setDeletePlan(null);
              fetchAll();
            }}>
              <Trash2 className="h-4 w-4 mr-1.5" /> {t('common.delete')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Manage Components Dialog */}
      <Dialog open={!!managePlan} onOpenChange={(open) => !open && setManagePlan(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>{t('food.componentsTitle', { name: managePlan?.name ?? '' })}</DialogTitle></DialogHeader>
          {managePlan && (
            <ManageComponentsDialog
              plan={managePlan}
              feedItems={feedItems}
              existingComponents={rationComponents.filter((c) => c.ration_plan_id === managePlan.id)}
              farmId={farm.id}
              currency={cur}
              onSaved={() => { fetchAll(); }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}


type FeedAutomationSetting = { enabled: boolean; schedule_time: string; time_zone: string };
type FeedRationAssignment = { id: string; target_group: string; ration_plan_id: string };
type FeedAutomationRun = { id: string; run_date: string; status: string; animals_processed: number; feed_lines: number; total_cost: number; triggered_by: string; created_at: string };

function FeedAutomationPanel({ farmId, currency, previewOnly = false, revision = 0 }: { farmId: string; currency: string; previewOnly?: boolean; revision?: number }) {
  const [setting, setSetting] = useState<FeedAutomationSetting>({ enabled: false, schedule_time: '18:00', time_zone: 'Africa/Nairobi' });
  const [plans, setPlans] = useState<RationPlan[]>([]);
  const [assignments, setAssignments] = useState<FeedRationAssignment[]>([]);
  const [animals, setAnimals] = useState<Array<{status: string | null; sex: string | null; pregnant: boolean | null}>>([]);
  const [components, setComponents] = useState<RationComponent[]>([]);
  const [inventory, setInventory] = useState<FeedItem[]>([]);
  const [runs, setRuns] = useState<FeedAutomationRun[]>([]);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const groups = ['Lactating', 'Dry', 'In-calf', 'Heifer', 'Calf', 'Bull'];
  const classify = (animal: {status: string | null; sex: string | null; pregnant: boolean | null}) => {
    const status = (animal.status || '').toLowerCase().trim();
    const sex = (animal.sex || '').toLowerCase().trim();
    // Preserve the animal's lifecycle state before using sex as a fallback.
    // In particular, male calves remain Calves and pregnant lactating cows remain Lactating.
    if (status === 'bull') return 'Bull';
    if (['lactating', 'milking', 'in milk'].includes(status)) return 'Lactating';
    if (['pregnant', 'in-calf', 'in calf'].includes(status) || animal.pregnant) return 'In-calf';
    if (status === 'dry') return 'Dry';
    if (status === 'heifer') return 'Heifer';
    if (status === 'calf') return 'Calf';
    if (['m', 'male'].includes(sex)) return 'Bull';
    return 'Unmapped';
  };

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    const [settingRes, planRes, assignmentRes, animalRes, runRes] = await Promise.all([
      supabase.from('feed_automation_settings').select('enabled,schedule_time,time_zone').eq('farm_id', farmId).maybeSingle(),
      supabase.from('ration_plans').select('*').eq('farm_id', farmId).eq('is_active', true).order('name'),
      supabase.from('feed_ration_assignments').select('id,target_group,ration_plan_id').eq('farm_id', farmId),
      supabase.from('animals').select('status,sex,pregnant').eq('farm_id', farmId).is('sold_date', null).is('deceased_date', null),
      supabase.from('feed_automation_runs').select('id,run_date,status,animals_processed,feed_lines,total_cost,triggered_by,created_at').eq('farm_id', farmId).order('run_date', { ascending: false }).limit(5),
    ]);
    const firstError = settingRes.error || planRes.error || assignmentRes.error || animalRes.error || runRes.error;
    if (firstError) setError(firstError.message);
    if (settingRes.data) setSetting({ enabled: settingRes.data.enabled, schedule_time: String(settingRes.data.schedule_time).slice(0,5), time_zone: settingRes.data.time_zone });
    setPlans(planRes.data || []);
    setAssignments(assignmentRes.data || []);
    setAnimals((animalRes.data || []).filter((animal) => !['sold', 'deceased', 'sick'].includes((animal.status || '').toLowerCase().trim())));
    const [componentRes, inventoryRes] = await Promise.all([
      supabase.from('ration_components').select('id,ration_plan_id,feed_inventory_id,quantity_per_day,unit').eq('farm_id', farmId),
      supabase.from('feed_inventory').select('*').eq('farm_id', farmId),
    ]);
    if (componentRes.error || inventoryRes.error) setError(componentRes.error?.message || inventoryRes.error?.message || '');
    setComponents(componentRes.data || []);
    setInventory(inventoryRes.data || []);
    setRuns(runRes.data || []);
    setLoading(false);
  }, [farmId]);

  useEffect(() => { refresh(); }, [refresh, revision]);

  const counts = groups.map((group) => ({ group, count: animals.filter((animal) => classify(animal) === group).length }));
  const unmapped = animals.filter((animal) => classify(animal) === 'Unmapped').length;
  const estimatedDailyCost = counts.reduce((sum, item) => {
    const assignment = assignments.find((a) => a.target_group === item.group);
    const plan = plans.find((p) => p.id === assignment?.ration_plan_id);
    return sum + item.count * Number(plan?.daily_feed_cost || 0);
  }, 0);
  const animalsAssigned = counts.reduce((sum, item) => {
    const assignment = assignments.find((a) => a.target_group === item.group);
    const hasComponents = assignment && plans.some((plan) => plan.id === assignment.ration_plan_id)
      && components.some((component) => component.ration_plan_id === assignment.ration_plan_id);
    return sum + (hasComponents ? item.count : 0);
  }, 0);
  const unassigned = animals.length - animalsAssigned;
  const plannedFeed = new Map<string, number>();
  counts.forEach(({ group, count }) => {
    const assignment = assignments.find((item) => item.target_group === group);
    if (!assignment || count === 0) return;
    components.filter((component) => component.ration_plan_id === assignment.ration_plan_id).forEach((component) => {
      plannedFeed.set(component.feed_inventory_id, (plannedFeed.get(component.feed_inventory_id) || 0) + Number(component.quantity_per_day) * count);
    });
  });
  const feedPreview = Array.from(plannedFeed.entries()).map(([feedId, quantity]) => {
    const feed = inventory.find((item) => item.id === feedId);
    return { id: feedId, name: feed?.name || 'Unknown feed', unit: feed?.unit || '', quantity, stock: Number(feed?.current_stock || 0), cost: Number(feed?.cost_per_unit || 0) };
  });
  const hasShortage = feedPreview.some((item) => item.stock < item.quantity);
  const canEnable = unassigned === 0 && feedPreview.length > 0 && !hasShortage;

  const saveSettings = async (next: FeedAutomationSetting) => {
    setSaving(true);
    setError('');
    const { error: saveError } = await supabase.from('feed_automation_settings').upsert({
      farm_id: farmId, enabled: next.enabled, schedule_time: next.schedule_time, time_zone: next.time_zone, updated_at: new Date().toISOString(),
    }, { onConflict: 'farm_id' });
    if (saveError) setError(saveError.message);
    else { setSetting(next); toast.success('Feed automation settings saved'); }
    setSaving(false);
  };

  const assignGroup = async (group: string, planId: string) => {
    setSaving(true);
    setError('');
    const existing = assignments.find((a) => a.target_group === group);
    const result = planId
      ? existing
        ? await supabase.from('feed_ration_assignments').update({ ration_plan_id: planId, updated_at: new Date().toISOString() }).eq('id', existing.id)
        : await supabase.from('feed_ration_assignments').insert({ farm_id: farmId, target_group: group, ration_plan_id: planId })
      : existing
        ? await supabase.from('feed_ration_assignments').delete().eq('id', existing.id)
        : { error: null };
    if (result.error) setError(result.error.message);
    else await refresh();
    setSaving(false);
  };

  const runToday = async () => {
    setRunning(true);
    setError('');
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: setting.time_zone }).format(new Date());
    const { data, error: runError } = await supabase.rpc('run_daily_feed_automation', { p_farm_id: farmId, p_run_date: today });
    if (runError) setError(runError.message);
    else {
      const result = data as { already_processed?: boolean; animals_processed?: number; feed_lines?: number; total_cost?: number; run_date?: string };
      toast.success(result?.already_processed ? 'Feed transactions have already been processed for this date' : 'Daily feed transactions processed');
      await refresh();
    }
    setRunning(false);
  };

  const groupCards = (
      <Card className="rounded-2xl border-border/80">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Ration assignments by animal state</CardTitle>
          <p className="text-xs text-muted-foreground">Planned daily usage only — stock is not deducted by this preview.</p>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-2" aria-busy="true">{groups.slice(0, 3).map((group) => <div key={group} className="h-24 animate-pulse rounded-xl bg-muted" />)}</div>
          ) : error && previewOnly ? (
            <p role="alert" className="text-sm text-destructive">{error} <Button variant="outline" size="sm" onClick={refresh}>Retry</Button></p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {groups.map((group) => {
                const count = counts.find((item) => item.group === group)?.count || 0;
                const selected = assignments.find((a) => a.target_group === group)?.ration_plan_id || '';
                const plan = plans.find((p) => p.id === selected);
                const lines = components.filter((component) => component.ration_plan_id === plan?.id);
                const shortage = count > 0 && lines.some((line) => {
                  const overall = feedPreview.find((item) => item.id === line.feed_inventory_id);
                  return !overall || !inventory.some((item) => item.id === line.feed_inventory_id) || overall.stock < overall.quantity;
                });
                return (
                  <div key={group} className="min-w-0 space-y-3 rounded-xl border border-border p-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div><p className="font-semibold">{group}</p><p className="text-xs text-muted-foreground">{count} animals</p></div>
                      <Badge variant={!plan || !lines.length || shortage ? 'outline' : 'secondary'} className={shortage ? 'border-destructive text-destructive' : ''}>
                        {!plan ? 'Unassigned' : !lines.length ? 'No components' : count === 0 ? 'No animals' : shortage ? 'Stock short' : 'Stock sufficient'}
                      </Badge>
                    </div>
                    {plan ? (
                      <>
                        <p className="break-words text-sm font-medium">{plan.name}</p>
                        {lines.length ? <div className="space-y-1.5">
                          {lines.map((line) => {
                            const feed = inventory.find((item) => item.id === line.feed_inventory_id);
                            const daily = Number(line.quantity_per_day) * count;
                            return <div key={line.id} className="rounded-lg bg-muted/40 p-2 text-xs">
                              <p className="font-medium">{feed?.name || 'Unknown feed'}</p>
                              <p className="mt-1 tabular-nums">{daily.toFixed(1)} {line.unit}/day planned for group</p>
                              <p className="text-muted-foreground tabular-nums">{feed ? Number(feed.current_stock).toFixed(1) + ' ' + feed.unit + ' available across farm' : 'Stock unavailable'}</p>
                            </div>;
                          })}
                        </div> : <p className="text-xs text-muted-foreground">Add feed components to complete this ration.</p>}
                      </>
                    ) : <p className="text-sm text-muted-foreground">No active ration assigned. {count > 0 ? 'Assign a ration before planning consumption.' : 'No animals currently need a ration in this group.'}</p>}
                    {!previewOnly && (
                      <Select value={selected || 'unassigned'} disabled={saving || loading} onValueChange={(value) => assignGroup(group, value === 'unassigned' ? '' : value)}>
                        <SelectTrigger aria-label={`Assign ration for ${group}`} className="w-full"><SelectValue placeholder="Select ration plan" /></SelectTrigger>
                        <SelectContent><SelectItem value="unassigned">No ration assigned</SelectItem>{plans.filter((plan) => plan.target_group === group || plan.target_group === 'All').map((plan) => <SelectItem key={plan.id} value={plan.id}>{plan.name} · {currency} {Number(plan.daily_feed_cost).toFixed(2)}/animal/day</SelectItem>)}</SelectContent>
                      </Select>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {unmapped > 0 && <p className="mt-3 text-xs text-warning-700">{unmapped} animals have an unrecognised status. Update their animal status before automating feed deductions.</p>}
        </CardContent>
      </Card>
  );
  if (previewOnly) return groupCards;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Active animals" value={animals.length} icon={Wheat} tone="primary" />
        <StatTile label="Animals with ration" value={animalsAssigned} icon={ClipboardList} tone="info" />
        <StatTile label="Unassigned" value={unassigned} icon={AlertTriangle} tone={unassigned ? 'danger' : 'primary'} />
        <StatTile label="Estimated daily cost" value={`${currency} ${estimatedDailyCost.toLocaleString(undefined, { maximumFractionDigits: 0 })}`} icon={Calculator} tone="accent" />
      </div>

      {groupCards}
      <Card className="rounded-2xl border-border/80">
        <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
          <div><CardTitle className="text-base">Daily feed automation</CardTitle><p className="mt-1 text-xs text-muted-foreground">Automatically posts feed consumption from each group&apos;s assigned ration.</p></div>
          <Badge variant={setting.enabled ? 'default' : 'secondary'}>{setting.enabled ? 'Enabled' : 'Paused'}</Badge>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between rounded-xl border p-3">
            <div><p className="text-sm font-medium">Automatic daily posting</p><p className="text-xs text-muted-foreground">Off by default. Enable only after reviewing group assignments and stock.</p></div>
            <Switch checked={setting.enabled} disabled={saving || loading || (!setting.enabled && !canEnable)} onCheckedChange={(enabled) => saveSettings({ ...setting, enabled })} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2"><Label>Posting time</Label><Input type="time" value={setting.schedule_time} disabled={saving || loading} onChange={(e) => setSetting({ ...setting, schedule_time: e.target.value })} onBlur={() => saveSettings(setting)} /></div>
            <div className="space-y-2"><Label>Farm timezone</Label><Input value={setting.time_zone} disabled readOnly /><p className="text-xs text-muted-foreground">Uses the timezone configured for this farm.</p></div>
          </div>
          <div className="rounded-xl border p-3">
            <p className="mb-2 text-sm font-medium">Today&apos;s planned consumption preview (not deducted)</p>
            {feedPreview.length === 0 ? <p className="text-xs text-muted-foreground">Assign active rations and add ration components to see expected daily usage.</p> : <div className="space-y-2">{feedPreview.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>{item.name}</span><span className="text-right tabular-nums">{item.quantity.toFixed(1)} {item.unit} planned · {item.stock.toFixed(1)} available {item.stock < item.quantity ? <Badge variant="destructive" className="ml-1">Short</Badge> : <Badge variant="secondary" className="ml-1">Sufficient</Badge>}</span></div>)}</div>}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/40 p-3">
            <div className="text-sm"><span className="font-medium">Run today manually</span><p className="text-xs text-muted-foreground">Safe to retry: one run per farm per local date.</p></div>
            <Button onClick={runToday} disabled={running || loading || unassigned > 0 || hasShortage || animals.length === 0}><Play className="mr-1.5 h-4 w-4" />{running ? 'Processing…' : 'Run today'}</Button>
          </div>
          {unassigned > 0 && <p className="text-xs text-warning-700">{unassigned} animals do not have a complete active ration mapping. Assign a ration with components to every group before enabling automation.</p>}
          {hasShortage && <p className="text-xs text-destructive">Stock is below the planned daily requirement for one or more feeds. Restock before enabling automation.</p>}
          {error && <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
        </CardContent>
      </Card>



      <Card className="rounded-2xl border-border/80">
        <CardHeader><CardTitle className="text-base">Actual deductions · recent automation runs</CardTitle></CardHeader>
        <CardContent>
          {runs.length === 0 ? <p className="text-sm text-muted-foreground">No automated feed runs recorded yet.</p> : <div className="space-y-2">{runs.map((run) => <div key={run.id} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 last:border-0"><div><p className="text-sm font-medium">{run.run_date}</p><p className="text-xs text-muted-foreground">{run.animals_processed} animals · {run.feed_lines} feed lines · {run.triggered_by}</p></div><div className="text-right"><Badge variant={run.status === 'completed' ? 'default' : 'destructive'}>{run.status}</Badge><p className="text-xs text-muted-foreground">{currency} {Number(run.total_cost).toFixed(2)}</p></div></div>)}</div>}
        </CardContent>
      </Card>
    </div>
  );
}

function AddFeedDialog({ farmId, onAdded }: { farmId: string; onAdded: () => void }) {
  const { t } = usePreferences();
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Concentrate');
  const [unit, setUnit] = useState('kg');
  const [currentStock, setCurrentStock] = useState('');
  const [reorderLevel, setReorderLevel] = useState('');
  const [costPerUnit, setCostPerUnit] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setError(t('food.err.feedName')); return; }
    setLoading(true);
    setError('');
    const { data: inserted, error: insertError } = await supabase.from('feed_inventory').insert({
      farm_id: farmId,
      name: name.trim(),
      category,
      unit,
      current_stock: 0,
      reorder_level: parseFloat(reorderLevel) || 0,
      cost_per_unit: parseFloat(costPerUnit) || 0,
      notes: notes.trim(),
    }).select('id').single();
    if (insertError) {
      setError(insertError.message);
      setLoading(false);
      return;
    }
    const stock = parseFloat(currentStock) || 0;
    if (stock > 0) {
      await supabase.from('feed_transactions').insert({
        feed_inventory_id: inserted?.id,
        farm_id: farmId,
        type: 'RESTOCK',
        quantity: stock,
        date: new Date().toISOString().slice(0, 10),
        notes: 'Initial stock',
      });
    }
    await logAudit({ farmId, tableName: 'feed_inventory', recordId: inserted?.id, action: 'INSERT', newValue: { name, category, unit } });
    setLoading(false);
    onAdded();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="feed-name">{t('food.label.feedName')}</Label>
          <Input id="feed-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Dairy Meal" required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="feed-category">{t('food.label.category')}</Label>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {feedCategories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="feed-unit">{t('food.label.unit')}</Label>
          <Select value={unit} onValueChange={setUnit}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {feedUnits.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="feed-stock">{t('food.label.currentStock')}</Label>
          <Input id="feed-stock" type="number" step="0.1" value={currentStock} onChange={(e) => setCurrentStock(e.target.value)} placeholder="0" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="feed-reorder">{t('food.label.reorderLevel')}</Label>
          <Input id="feed-reorder" type="number" step="0.1" value={reorderLevel} onChange={(e) => setReorderLevel(e.target.value)} placeholder="0" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="feed-cost">{t('food.label.costPerUnit')}</Label>
          <Input id="feed-cost" type="number" step="0.01" value={costPerUnit} onChange={(e) => setCostPerUnit(e.target.value)} placeholder="0" />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="feed-notes">{t('common.notes')}</Label>
        <Input id="feed-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t('common.optional')} />
      </div>
      {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
      <Button type="submit" className="w-full" disabled={loading}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : t('food.addFeed')}
      </Button>
    </form>
  );
}

function EditFeedDialog({ feed, farmId, onSaved }: { feed: FeedItem; farmId: string; onSaved: () => void }) {
  const { t } = usePreferences();
  const [name, setName] = useState(feed.name);
  const [category, setCategory] = useState(feed.category);
  const [unit, setUnit] = useState(feed.unit);
  const [reorderLevel, setReorderLevel] = useState(String(feed.reorder_level));
  const [costPerUnit, setCostPerUnit] = useState(String(feed.cost_per_unit));
  const [notes, setNotes] = useState(feed.notes || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setError(t('food.err.feedName')); return; }
    setLoading(true);
    setError('');
    const prev = { ...feed };
    const { error: updateError } = await supabase.from('feed_inventory').update({
      name: name.trim(),
      category,
      unit,
      reorder_level: parseFloat(reorderLevel) || 0,
      cost_per_unit: parseFloat(costPerUnit) || 0,
      notes: notes.trim(),
    }).eq('id', feed.id);
    if (updateError) {
      setError(updateError.message);
      setLoading(false);
      return;
    }
    await logAudit({ farmId, tableName: 'feed_inventory', recordId: feed.id, action: 'UPDATE', previousValue: prev, newValue: { name, category, unit } });
    setLoading(false);
    onSaved();
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label>{t('food.label.feedNamePlain')}</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div className="space-y-2">
          <Label>{t('food.label.category')}</Label>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {feedCategories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label>{t('food.label.unit')}</Label>
          <Select value={unit} onValueChange={setUnit}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {feedUnits.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>{t('food.label.reorderLevel')}</Label>
          <Input type="number" step="0.1" value={reorderLevel} onChange={(e) => setReorderLevel(e.target.value)} />
        </div>
      </div>
      <div className="space-y-2">
        <Label>{t('food.label.costPerUnit')}</Label>
        <Input type="number" step="0.01" value={costPerUnit} onChange={(e) => setCostPerUnit(e.target.value)} />
      </div>
      <div className="space-y-2">
        <Label>{t('common.notes')}</Label>
        <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
      <Button type="submit" className="w-full" disabled={loading}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4 mr-1.5" />}
        {t('food.saveChanges')}
      </Button>
    </form>
  );
}

function TransactionDialog({ feed, farmId, type, onSaved }: {
  feed: FeedItem; farmId: string; type: string; onSaved: () => void;
}) {
  const { t } = usePreferences();
  const [quantity, setQuantity] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = parseFloat(quantity);
    if (isNaN(qty) || qty <= 0) { setError(t('food.err.quantity')); return; }
    if (type === 'CONSUME' && qty > Number(feed.current_stock)) {
      setError(t('food.err.exceedsStock', { stock: Number(feed.current_stock), unit: feed.unit }));
      return;
    }
    setLoading(true);
    setError('');
    const { data: inserted, error: insertError } = await supabase.from('feed_transactions').insert({
      feed_inventory_id: feed.id,
      farm_id: farmId,
      type,
      quantity: qty,
      date,
      notes: notes.trim(),
    }).select('id').single();
    if (insertError) {
      setError(insertError.message);
      setLoading(false);
      return;
    }
    await logAudit({ farmId, tableName: 'feed_transactions', recordId: inserted?.id, action: 'INSERT', newValue: { feed: feed.name, type, quantity: qty } });
    if (type === 'CONSUME') {
      const newStock = Number(feed.current_stock) - qty;
      if (feed.reorder_level > 0 && newStock <= feed.reorder_level) {
        sendFarmAlert(farmId, 'low_feed', 'Low Feed Stock', `${feed.name} is running low. Current stock: ${newStock.toFixed(1)} ${feed.unit}. Reorder level: ${feed.reorder_level} ${feed.unit}.`);
      }
    }
    setLoading(false);
    onSaved();
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className="rounded-lg bg-muted/50 p-3 flex items-center justify-between">
        <span className="text-sm text-muted-foreground">{t('food.label.currentStock')}</span>
        <span className="font-display text-lg font-bold">{Number(feed.current_stock).toFixed(1)} {feed.unit}</span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label>{t('food.label.quantityUnit', { unit: feed.unit })}</Label>
          <Input type="number" step="0.1" value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="0" required />
        </div>
        <div className="space-y-2">
          <Label>{t('common.date')}</Label>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
      </div>
      <div className="space-y-2">
        <Label>{t('common.notes')}</Label>
        <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t('common.optional')} />
      </div>
      {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
      <Button type="submit" className="w-full" disabled={loading}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : type === 'RESTOCK' ? t('food.recordRestock') : t('food.recordConsumption')}
      </Button>
    </form>
  );
}

function EditTxnDialog({ txn, feedItems, farmId, onSaved }: {
  txn: FeedTransaction; feedItems: FeedItem[]; farmId: string; onSaved: () => void;
}) {
  const { t } = usePreferences();
  const [quantity, setQuantity] = useState(String(txn.quantity));
  const [date, setDate] = useState(txn.date);
  const [notes, setNotes] = useState(txn.notes || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const feedName = feedItems.find((f) => f.id === txn.feed_inventory_id)?.name || t('food.unknown');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = parseFloat(quantity);
    if (isNaN(qty) || qty <= 0) { setError(t('food.err.quantity')); return; }
    setLoading(true);
    setError('');
    const prev = { ...txn };
    const { error: updateError } = await supabase.from('feed_transactions').update({
      quantity: qty,
      date,
      notes: notes.trim(),
    }).eq('id', txn.id);
    if (updateError) {
      setError(updateError.message);
      setLoading(false);
      return;
    }
    await logAudit({ farmId, tableName: 'feed_transactions', recordId: txn.id, action: 'UPDATE', previousValue: prev, newValue: { quantity: qty, date } });
    setLoading(false);
    onSaved();
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className="rounded-lg bg-muted/50 p-3">
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">{feedName}</span>
          <Badge variant={txn.type === 'RESTOCK' ? 'default' : 'secondary'} className="text-xs">
            {txn.type === 'RESTOCK' ? t('food.txn.restock') : t('food.txn.consumed')}
          </Badge>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label>{t('food.label.quantity')}</Label>
          <Input type="number" step="0.1" value={quantity} onChange={(e) => setQuantity(e.target.value)} required />
        </div>
        <div className="space-y-2">
          <Label>{t('common.date')}</Label>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
      </div>
      <div className="space-y-2">
        <Label>{t('common.notes')}</Label>
        <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
      <Button type="submit" className="w-full" disabled={loading}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4 mr-1.5" />}
        {t('food.saveChanges')}
      </Button>
    </form>
  );
}

function AddPlanDialog({ farmId, onAdded }: { farmId: string; onAdded: () => void }) {
  const { t } = usePreferences();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [targetGroup, setTargetGroup] = useState('Lactating');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setError(t('food.err.planName')); return; }
    setLoading(true);
    setError('');
    const { data: inserted, error: insertError } = await supabase.from('ration_plans').insert({
      farm_id: farmId,
      name: name.trim(),
      description: description.trim(),
      target_group: targetGroup,
    }).select('id').single();
    if (insertError) {
      setError(insertError.message);
      setLoading(false);
      return;
    }
    await logAudit({ farmId, tableName: 'ration_plans', recordId: inserted?.id, action: 'INSERT', newValue: { name, target_group: targetGroup } });
    setLoading(false);
    onAdded();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label>{t('food.label.planName')}</Label>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Lactating Cow Diet" required />
      </div>
      <div className="space-y-2">
        <Label>{t('food.label.targetGroup')}</Label>
        <Select value={targetGroup} onValueChange={setTargetGroup}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            {targetGroups.map((g) => <SelectItem key={g} value={g}>{g}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label>{t('food.label.description')}</Label>
        <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t('food.placeholder.description')} />
      </div>
      {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
      <Button type="submit" className="w-full" disabled={loading}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : t('food.createPlan')}
      </Button>
    </form>
  );
}

function EditPlanDialog({ plan, farmId, onSaved }: { plan: RationPlan; farmId: string; onSaved: () => void }) {
  const { t } = usePreferences();
  const [name, setName] = useState(plan.name);
  const [description, setDescription] = useState(plan.description || '');
  const [targetGroup, setTargetGroup] = useState(plan.target_group);
  const [isActive, setIsActive] = useState(plan.is_active);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setError(t('food.err.planName')); return; }
    setLoading(true);
    setError('');
    const prev = { ...plan };
    const { error: updateError } = await supabase.from('ration_plans').update({
      name: name.trim(),
      description: description.trim(),
      target_group: targetGroup,
      is_active: isActive,
      updated_at: new Date().toISOString(),
    }).eq('id', plan.id);
    if (updateError) {
      setError(updateError.message);
      setLoading(false);
      return;
    }
    await logAudit({ farmId, tableName: 'ration_plans', recordId: plan.id, action: 'UPDATE', previousValue: prev, newValue: { name, target_group: targetGroup, is_active: isActive } });
    setLoading(false);
    onSaved();
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className="space-y-2">
        <Label>{t('food.label.planNamePlain')}</Label>
        <Input value={name} onChange={(e) => setName(e.target.value)} required />
      </div>
      <div className="space-y-2">
        <Label>{t('food.label.targetGroup')}</Label>
        <Select value={targetGroup} onValueChange={setTargetGroup}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            {targetGroups.map((g) => <SelectItem key={g} value={g}>{g}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label>{t('food.label.description')}</Label>
        <Input value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2.5">
        <span className="text-sm font-medium">{t('food.label.active')}</span>
        <Switch checked={isActive} onCheckedChange={setIsActive} />
      </div>
      {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
      <Button type="submit" className="w-full" disabled={loading}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4 mr-1.5" />}
        {t('food.saveChanges')}
      </Button>
    </form>
  );
}

function ManageComponentsDialog({ plan, feedItems, existingComponents, farmId, currency, onSaved }: {
  plan: RationPlan;
  feedItems: FeedItem[];
  existingComponents: RationComponent[];
  farmId: string;
  currency: string;
  onSaved: () => void;
}) {
  const { t } = usePreferences();
  const [components, setComponents] = useState<RationComponent[]>(existingComponents);
  const [selectedFeed, setSelectedFeed] = useState('');
  const [qtyPerDay, setQtyPerDay] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const feed = feedItems.find((f) => f.id === selectedFeed);
    if (!feed) { setError(t('food.err.selectFeed')); return; }
    const qty = parseFloat(qtyPerDay);
    if (isNaN(qty) || qty <= 0) { setError(t('food.err.quantity')); return; }
    setLoading(true);
    setError('');
    const { data: inserted, error: insertError } = await supabase.from('ration_components').insert({
      ration_plan_id: plan.id,
      farm_id: farmId,
      feed_inventory_id: feed.id,
      quantity_per_day: qty,
      unit: feed.unit,
    }).select('id').single();
    if (insertError) {
      setError(insertError.message);
      setLoading(false);
      return;
    }
    setComponents([...components, {
      id: inserted?.id || '',
      ration_plan_id: plan.id,
      feed_inventory_id: feed.id,
      quantity_per_day: qty,
      unit: feed.unit,
      feed_name: feed.name,
      feed_category: feed.category,
      cost_per_unit: feed.cost_per_unit,
    }]);
    setQtyPerDay('');
    setSelectedFeed('');
    setLoading(false);
    onSaved();
  };

  const handleDelete = async (comp: RationComponent) => {
    const { error } = await supabase.from('ration_components').delete().eq('id', comp.id);
    if (error) { toast.error(t('food.removeFailed', { message: error.message })); return; }
    setComponents(components.filter((c) => c.id !== comp.id));
    onSaved();
  };

  const handleUpdateQty = async (comp: RationComponent, newQty: string) => {
    const qty = parseFloat(newQty);
    if (isNaN(qty) || qty <= 0) return;
    const { error } = await supabase.from('ration_components').update({ quantity_per_day: qty }).eq('id', comp.id);
    if (error) { toast.error(t('food.updateFailed', { message: error.message })); return; }
    setComponents(components.map((c) => c.id === comp.id ? { ...c, quantity_per_day: qty } : c));
    onSaved();
  };

  const totalDailyCost = components.reduce((s, c) => {
    const feed = feedItems.find((f) => f.id === c.feed_inventory_id);
    return s + (Number(c.quantity_per_day) * Number(feed?.cost_per_unit || 0));
  }, 0);

  return (
    <div className="space-y-4">
      {/* Add component form */}
      {feedItems.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-4">{t('food.addFeedsFirst')}</p>
      ) : (
        <form onSubmit={handleAdd} className="space-y-3 rounded-lg border border-border p-3">
          <p className="text-sm font-medium">{t('food.addComponentTitle')}</p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label>{t('food.label.feedItem')}</Label>
              <Select value={selectedFeed} onValueChange={setSelectedFeed}>
                <SelectTrigger><SelectValue placeholder={t('food.selectFeedPlaceholder')} /></SelectTrigger>
                <SelectContent>
                  {feedItems.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>{t('food.label.qtyPerCowDay')}</Label>
              <Input type="number" step="0.1" value={qtyPerDay} onChange={(e) => setQtyPerDay(e.target.value)} placeholder="0" required />
            </div>
          </div>
          {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
          <Button type="submit" size="sm" disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4 mr-1" />}
            {t('food.addComponent')}
          </Button>
        </form>
      )}

      {/* Component list */}
      {components.length > 0 && (
        <div className="space-y-2">
          {components.map((c) => {
            const feed = feedItems.find((f) => f.id === c.feed_inventory_id);
            const lineCost = Number(c.quantity_per_day) * Number(feed?.cost_per_unit || 0);
            return (
              <div key={c.id} className="flex items-center justify-between rounded-lg border border-border p-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium">{feed?.name || c.feed_name || t('food.unknown')}</p>
                    {feed?.category && <Badge variant="secondary" className="text-xs">{t(`food.category.${feed.category}`, feed.category)}</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {t('food.componentLinePerCow', { qty: Number(c.quantity_per_day).toFixed(1), unit: c.unit, currency, cost: feed?.cost_per_unit?.toFixed(0) || 0, lineCost: lineCost.toFixed(2) })}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Input
                    type="number"
                    step="0.1"
                    defaultValue={c.quantity_per_day}
                    onBlur={(e) => { if (e.target.value !== String(c.quantity_per_day)) handleUpdateQty(c, e.target.value); }}
                    className="w-20 h-8 text-sm"
                  />
                  <button onClick={() => handleDelete(c)} className="text-muted-foreground hover:text-destructive transition-colors p-1">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
          <div className="flex items-center justify-between rounded-lg bg-primary/5 border border-primary/20 px-3 py-2.5">
            <span className="text-sm font-medium">{t('food.totalCostPerCowDay')}</span>
            <span className="font-display text-lg font-bold text-primary">{currency} {totalDailyCost.toFixed(2)}</span>
          </div>
        </div>
      )}
    </div>
  );
}


