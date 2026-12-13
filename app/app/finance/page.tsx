'use client';

import { useEffect, useState, useCallback } from 'react';
import { Plus, Calculator, Loader2, TrendingUp, TrendingDown, DollarSign, Pencil, Trash2, Save, Calendar } from 'lucide-react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/ui/page-header';
import { StatTile } from '@/components/ui/stat-tile';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { supabase } from '@/lib/supabase';
import { useFarm } from '@/lib/farm-context';
import { validateExpense, validateSale, logAudit, ValidationIssue } from '@/lib/validation';
import { ValidationConfirmDialog } from '@/components/validation-confirm-dialog';
import { usePreferences } from '@/lib/preferences-context';

type Expense = { id: string; date: string; category: string; description: string; amount: number };
type Sale = { id: string; date: string; customer: string; litres: number; price_per_litre: number; total: number; payment_status: string };

const expenseCategories = ['Feed', 'Labour', 'Veterinary', 'Medicine', 'Fuel', 'Electricity', 'Water', 'Repairs', 'Equipment', 'Transport', 'Rent', 'Loans', 'Other'];
const paymentStatuses = ['Pending', 'Paid', 'Partial', 'Overdue'];

export default function FinancePage() {
  const { t } = usePreferences();
  const { farm, canAccessFinance } = useFarm();
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [feedInventory, setFeedInventory] = useState<{ name: string; current_stock: number; unit_cost: number; unit: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'overview' | 'expenses' | 'sales'>('overview');
  const [addExpenseOpen, setAddExpenseOpen] = useState(false);
  const [addSaleOpen, setAddSaleOpen] = useState(false);
  const [editExpense, setEditExpense] = useState<Expense | null>(null);
  const [editSale, setEditSale] = useState<Sale | null>(null);
  const [deleteExpense, setDeleteExpense] = useState<Expense | null>(null);
  const [deleteSale, setDeleteSale] = useState<Sale | null>(null);

  const fetchAll = useCallback(async () => {
    if (!farm) return;
    setLoading(true);
    // Keep a full year of records so the annual summary is genuinely year-to-date,
    // while the trend visualisation below remains focused on the latest six months.
    const twelveMonthsAgo = new Date();
    twelveMonthsAgo.setMonth(twelveMonthsAgo.getMonth() - 11);
    twelveMonthsAgo.setDate(1);
    const startDate = twelveMonthsAgo.toISOString().slice(0, 10);
    const [expRes, saleRes, feedRes] = await Promise.all([
      supabase.from('expenses').select('*').eq('farm_id', farm.id).gte('date', startDate).order('date', { ascending: false }),
      supabase.from('milk_sales').select('*').eq('farm_id', farm.id).gte('date', startDate).order('date', { ascending: false }),
      supabase.from('feed_inventory').select('name, current_stock, unit_cost, unit').eq('farm_id', farm.id),
    ]);
    setExpenses(expRes.data || []);
    setSales(saleRes.data || []);
    setFeedInventory(feedRes.data || []);
    setLoading(false);
  }, [farm]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  if (!farm) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <Calculator className="h-12 w-12 text-muted-foreground mb-4" />
        <p className="text-muted-foreground">{t('finance.noFarmBody')}</p>
      </div>
    );
  }

  if (!canAccessFinance) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <Calculator className="h-12 w-12 text-muted-foreground mb-4" />
        <h2 className="font-display text-xl font-semibold mb-2">{t('finance.restrictedTitle')}</h2>
        <p className="text-muted-foreground">{t('finance.restrictedBody')}</p>
      </div>
    );
  }

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  const mtdExpenses = expenses.filter((e) => e.date >= monthStart.slice(0, 10)).reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const mtdIncome = sales.filter((s) => s.date >= monthStart.slice(0, 10)).reduce((s, sale) => s + (Number(sale.total) || 0), 0);
  const totalLitresSold = sales.filter((s) => s.date >= monthStart.slice(0, 10)).reduce((s, sale) => s + (Number(sale.litres) || 0), 0);
  const profit = mtdIncome - mtdExpenses;
  const costPerLitre = totalLitresSold > 0 ? mtdExpenses / totalLitresSold : 0;
  const marginPerLitre = totalLitresSold > 0 ? profit / totalLitresSold : 0;
  const cur = farm.currency;

  const expenseByCategory = expenseCategories.map((cat) => ({
    category: cat,
    amount: expenses.filter((e) => e.category === cat).reduce((s, e) => s + (Number(e.amount) || 0), 0),
  })).filter((e) => e.amount > 0).sort((a, b) => b.amount - a.amount);

  // 6-month revenue vs expenses trend
  const monthlyTrend: { month: string; revenue: number; expenses: number; profit: number }[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const mStart = d.toISOString().slice(0, 10);
    const mEnd = new Date(d.getFullYear(), d.getMonth() + 1, 0).toISOString().slice(0, 10);
    const mExp = expenses.filter((e) => e.date >= mStart && e.date <= mEnd).reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const mRev = sales.filter((s) => s.date >= mStart && s.date <= mEnd).reduce((s, sale) => s + (Number(sale.total) || 0), 0);
    monthlyTrend.push({
      month: d.toLocaleDateString('en', { month: 'short' }),
      revenue: Math.round(mRev),
      expenses: Math.round(mExp),
      profit: Math.round(mRev - mExp),
    });
  }

  // Annual summary (current year)
  const yearStart = new Date(now.getFullYear(), 0, 1).toISOString().slice(0, 10);
  const ytdExpenses = expenses.filter((e) => e.date >= yearStart).reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const ytdRevenue = sales.filter((s) => s.date >= yearStart).reduce((s, sale) => s + (Number(sale.total) || 0), 0);
  const ytdProfit = ytdRevenue - ytdExpenses;
  const ytdLitres = sales.filter((s) => s.date >= yearStart).reduce((s, sale) => s + (Number(sale.litres) || 0), 0);

  // Feed inventory valuation
  const feedInventoryValue = feedInventory.reduce(
    (sum, item) => sum + (Number(item.current_stock) || 0) * (Number(item.unit_cost) || 0),
    0
  );

  return (
    <div className="space-y-4 max-w-shell mx-auto">
      <PageHeader
        title={t('finance.title')}
        description={t('finance.subtitle')}
        actions={
          <>
            <Dialog open={addExpenseOpen} onOpenChange={setAddExpenseOpen}>
              <DialogTrigger asChild>
                <Button variant="outline"><Plus className="h-4 w-4 mr-1.5" aria-hidden />{t('finance.btn.expense')}</Button>
              </DialogTrigger>
              <AddExpenseDialog farmId={farm.id} onAdded={() => { setAddExpenseOpen(false); fetchAll(); }} />
            </Dialog>
            <Dialog open={addSaleOpen} onOpenChange={setAddSaleOpen}>
              <DialogTrigger asChild>
                <Button><Plus className="h-4 w-4 mr-1.5" aria-hidden />{t('finance.btn.milkSale')}</Button>
              </DialogTrigger>
              <AddSaleDialog farmId={farm.id} onAdded={() => { setAddSaleOpen(false); fetchAll(); }} />
            </Dialog>
          </>
        }
      />

      <div className="flex gap-1 overflow-x-auto border-b border-border -mx-1 px-1" role="tablist" aria-label="Finance sections">
        {(['overview', 'expenses', 'sales'] as const).map((tabKey) => (
          <button
            key={tabKey}
            onClick={() => setTab(tabKey)}
            className={`shrink-0 px-4 min-h-touch text-sm font-medium capitalize transition-colors border-b-2 ${
              tab === tabKey ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {t(`finance.tab.${tabKey}`)}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="space-y-5">
          <section className="relative overflow-hidden rounded-2xl border border-primary/15 bg-gradient-to-br from-primary/[0.09] via-card to-card p-5 shadow-sm sm:p-6">
            <div className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full bg-primary/[0.07] blur-2xl" />
            <div className="relative flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-primary">
                  <Calculator className="h-3.5 w-3.5" />
                  {t('finance.title')}
                </div>
                <h2 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
                  {t('finance.annual.title', { year: now.getFullYear() })}
                </h2>
                <p className="max-w-xl text-sm text-muted-foreground">
                  {t('finance.subtitle')}
                </p>
              </div>
              <div className="flex items-center gap-2 self-start rounded-full border border-border/70 bg-background/80 px-3 py-1.5 text-xs font-medium text-muted-foreground sm:self-auto">
                <span className="h-2 w-2 rounded-full bg-success" />
                {loading ? t('common.loading') : 'Live farm records'}
              </div>
            </div>
          </section>

          <section aria-label="Month-to-date financial performance" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="group rounded-2xl border border-border/70 bg-card p-4 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('finance.stat.incomeMtd')}</span>
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-success/10 text-success"><TrendingUp className="h-4 w-4" /></span>
              </div>
              <p className="mt-4 font-display text-2xl font-bold tracking-tight tabular-nums sm:text-3xl">{cur} {mtdIncome.toLocaleString()}</p>
              <p className="mt-1 text-xs text-muted-foreground">Recorded milk sales this month</p>
            </div>
            <div className="group rounded-2xl border border-border/70 bg-card p-4 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('finance.stat.expensesMtd')}</span>
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-destructive/10 text-destructive"><TrendingDown className="h-4 w-4" /></span>
              </div>
              <p className="mt-4 font-display text-2xl font-bold tracking-tight tabular-nums sm:text-3xl">{cur} {mtdExpenses.toLocaleString()}</p>
              <p className="mt-1 text-xs text-muted-foreground">Recorded farm costs this month</p>
            </div>
            <div className="group rounded-2xl border border-border/70 bg-card p-4 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('finance.stat.estProfit')}</span>
                <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${profit >= 0 ? 'bg-success/10 text-success' : 'bg-destructive/10 text-destructive'}`}><DollarSign className="h-4 w-4" /></span>
              </div>
              <p className={`mt-4 font-display text-2xl font-bold tracking-tight tabular-nums sm:text-3xl ${profit >= 0 ? 'text-success' : 'text-destructive'}`}>{cur} {profit.toLocaleString()}</p>
              <p className="mt-1 text-xs text-muted-foreground">Income less expenses · month to date</p>
            </div>
            <div className="group rounded-2xl border border-border/70 bg-card p-4 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('finance.stat.costPerLitre')}</span>
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary"><Calculator className="h-4 w-4" /></span>
              </div>
              <p className="mt-4 font-display text-2xl font-bold tracking-tight tabular-nums sm:text-3xl">{cur} {costPerLitre.toFixed(1)}</p>
              <p className="mt-1 text-xs text-muted-foreground">{totalLitresSold.toLocaleString()} L sold this month</p>
            </div>
          </section>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(280px,0.8fr)]">
            <Card className="overflow-hidden rounded-2xl border-border/70 shadow-sm">
              <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 border-b border-border/60 pb-4">
                <div>
                  <CardTitle className="text-base font-semibold">{t('finance.chart.title')}</CardTitle>
                  <p className="mt-1 text-xs text-muted-foreground">Track income, operating costs and net performance over time.</p>
                </div>
                <Badge variant="secondary" className="shrink-0">6 months</Badge>
              </CardHeader>
              <CardContent className="pt-5">
                <ResponsiveContainer width="100%" height={300}>
                  <LineChart data={monthlyTrend} margin={{ top: 8, right: 12, left: 2, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 5" stroke="hsl(var(--border))" opacity={0.55} vertical={false} />
                    <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} dy={10} />
                    <YAxis axisLine={false} tickLine={false} width={58} tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} tickFormatter={(v) => v >= 1000 ? `${cur} ${(v / 1000).toFixed(1)}k` : `${cur} ${v}`} />
                    <Tooltip
                      cursor={{ stroke: 'hsl(var(--primary))', strokeDasharray: '4 4', opacity: 0.35 }}
                      contentStyle={{ backgroundColor: 'hsl(var(--popover))', border: '1px solid hsl(var(--border))', borderRadius: '12px', boxShadow: '0 8px 24px rgba(0,0,0,0.08)', fontSize: '12px' }}
                      formatter={(value: number, name: string) => [`${cur} ${Number(value).toLocaleString()}`, name]}
                    />
                    <Legend iconType="circle" iconSize={7} wrapperStyle={{ fontSize: '11px', paddingTop: '14px' }} />
                    <Line type="monotone" dataKey="revenue" name={t('finance.chart.revenue')} stroke="hsl(var(--success))" strokeWidth={3} dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: 'hsl(var(--background))' }} />
                    <Line type="monotone" dataKey="expenses" name={t('finance.chart.expenses')} stroke="hsl(var(--destructive))" strokeWidth={2.5} dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: 'hsl(var(--background))' }} />
                    <Line type="monotone" dataKey="profit" name={t('finance.chart.profit')} stroke="hsl(var(--primary))" strokeWidth={2.5} strokeDasharray="6 4" dot={false} activeDot={{ r: 5 }} />
                  </LineChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card className="rounded-2xl border-border/70 shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-semibold">{t('finance.expenseBreakdown')}</CardTitle>
                <p className="text-xs text-muted-foreground">Where farm spending is going across recorded categories.</p>
              </CardHeader>
              <CardContent>
                {expenseByCategory.length > 0 ? (
                  <div className="space-y-4">
                    <div className="rounded-xl bg-muted/50 p-3">
                      <p className="text-xs text-muted-foreground">Total recorded expenses</p>
                      <p className="mt-1 font-display text-xl font-bold tabular-nums">{cur} {expenseByCategory.reduce((sum, item) => sum + item.amount, 0).toLocaleString()}</p>
                    </div>
                    <div className="max-h-[250px] space-y-3 overflow-y-auto pr-1">
                      {expenseByCategory.map((e) => {
                        const total = expenseByCategory.reduce((sum, item) => sum + item.amount, 0);
                        const pct = total > 0 ? (e.amount / total) * 100 : 0;
                        return (
                          <div key={e.category} className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="min-w-0 truncate font-medium">{t(`finance.cat.${e.category}`, e.category)}</span>
                              <span className="shrink-0 tabular-nums text-muted-foreground">{cur} {e.amount.toLocaleString()}</span>
                            </div>
                            <div className="h-2 overflow-hidden rounded-full bg-muted">
                              <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <EmptyState icon={Calculator} title={t('finance.emptyExpenses')} bordered={false} className="py-10" />
                )}
              </CardContent>
            </Card>
          </div>

          <Card className="overflow-hidden rounded-2xl border-border/70 shadow-sm">
            <CardHeader className="border-b border-border/60 pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base font-semibold"><Calendar className="h-4 w-4 text-primary" />Annual performance</CardTitle>
                  <p className="mt-1 text-xs text-muted-foreground">Year-to-date totals based on recorded transactions.</p>
                </div>
                <Badge variant="outline">{now.getFullYear()}</Badge>
              </div>
            </CardHeader>
            <CardContent className="pt-4">
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <div className="rounded-xl bg-success/5 p-3">
                  <p className="text-xs text-muted-foreground">{t('finance.annual.revenue')}</p>
                  <p className="mt-1 font-display text-xl font-bold tabular-nums text-success">{cur} {ytdRevenue.toLocaleString()}</p>
                </div>
                <div className="rounded-xl bg-destructive/5 p-3">
                  <p className="text-xs text-muted-foreground">{t('finance.annual.expenses')}</p>
                  <p className="mt-1 font-display text-xl font-bold tabular-nums text-destructive">{cur} {ytdExpenses.toLocaleString()}</p>
                </div>
                <div className="rounded-xl bg-primary/5 p-3">
                  <p className="text-xs text-muted-foreground">{t('finance.annual.profit')}</p>
                  <p className={`mt-1 font-display text-xl font-bold tabular-nums ${ytdProfit >= 0 ? 'text-success' : 'text-destructive'}`}>{cur} {ytdProfit.toLocaleString()}</p>
                </div>
                <div className="rounded-xl bg-muted/60 p-3">
                  <p className="text-xs text-muted-foreground">{t('finance.annual.litresSold')}</p>
                  <p className="mt-1 font-display text-xl font-bold tabular-nums">{ytdLitres.toLocaleString()} L</p>
                </div>
              </div>
              <div className="mt-4 flex flex-col justify-between gap-2 border-t border-border/60 pt-4 sm:flex-row sm:items-center">
                <div>
                  <p className="text-xs text-muted-foreground">{t('finance.annual.feedValue')}</p>
                  <p className="mt-1 font-display text-lg font-bold tabular-nums">{cur} {feedInventoryValue.toLocaleString()}</p>
                </div>
                <p className="max-w-md text-left text-xs leading-relaxed text-muted-foreground sm:text-right">{t('finance.annual.feedValueHint')}</p>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'expenses' && (
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            {loading ? (
              <div className="space-y-2 p-4">
                {[...Array(4)].map((_, i) => <div key={i} className="h-14 rounded-lg bg-muted animate-pulse" />)}
              </div>
            ) : expenses.length === 0 ? (
              <EmptyState
                icon={Calculator}
                title={t('finance.emptyExpenses')}
                action={<Button variant="outline" onClick={() => setAddExpenseOpen(true)}><Plus className="h-4 w-4 mr-1.5" aria-hidden />{t('finance.btn.addExpense')}</Button>}
                bordered={false}
                className="py-16"
              />
            ) : (
              <><div className="space-y-3 p-3 sm:hidden">{expenses.map((e)=><article key={e.id} className="rounded-xl border p-3"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><Badge variant="secondary" className="text-xs">{t(`finance.cat.${e.category}`,e.category)}</Badge><p className="mt-2 text-xs text-muted-foreground">{e.date}</p><p className="mt-1 break-words text-sm">{e.description||'—'}</p></div><p className="shrink-0 text-right font-semibold tabular-nums">{cur} {Number(e.amount).toLocaleString()}</p></div><div className="mt-3 flex justify-end gap-2 border-t pt-2"><Button type="button" variant="outline" size="sm" className="min-h-10" onClick={()=>setEditExpense(e)}><Pencil className="mr-1.5 h-3.5 w-3.5"/>{t('common.edit')}</Button><Button type="button" variant="ghost" size="sm" className="min-h-10 text-danger-700" onClick={()=>setDeleteExpense(e)}><Trash2 className="mr-1.5 h-3.5 w-3.5"/>{t('common.delete')}</Button></div></article>)}</div><div className="hidden overflow-x-auto sm:block"><table className="w-full text-sm"><thead><tr className="border-b bg-muted/50"><th className="px-4 py-2.5 text-left">{t('common.date')}</th><th className="px-4 py-2.5 text-left">{t('finance.col.category')}</th><th className="hidden px-4 py-2.5 text-left sm:table-cell">{t('finance.col.description')}</th><th className="px-4 py-2.5 text-right">{t('finance.col.amount')}</th><th/></tr></thead><tbody>{expenses.map((e)=><tr key={e.id} className="border-b"><td className="px-4 py-2.5">{e.date}</td><td className="px-4 py-2.5"><Badge variant="secondary">{t(`finance.cat.${e.category}`,e.category)}</Badge></td><td className="hidden px-4 py-2.5 sm:table-cell">{e.description||'—'}</td><td className="px-4 py-2.5 text-right font-semibold">{cur} {Number(e.amount).toLocaleString()}</td><td className="whitespace-nowrap px-4 py-2.5 text-right"><button onClick={()=>setEditExpense(e)} aria-label={t('common.edit')} className="inline-flex h-9 w-9 items-center justify-center"><Pencil className="h-3.5 w-3.5"/></button><button onClick={()=>setDeleteExpense(e)} aria-label={t('common.delete')} className="inline-flex h-9 w-9 items-center justify-center"><Trash2 className="h-3.5 w-3.5"/></button></td></tr>)}</tbody></table></div></>
            )}
          </CardContent>
        </Card>
      )}

      {tab === 'sales' && (
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            {loading ? (
              <div className="space-y-2 p-4">
                {[...Array(4)].map((_, i) => <div key={i} className="h-14 rounded-lg bg-muted animate-pulse" />)}
              </div>
            ) : sales.length === 0 ? (
              <EmptyState
                icon={DollarSign}
                title={t('finance.emptySales')}
                action={<Button onClick={() => setAddSaleOpen(true)}><Plus className="h-4 w-4 mr-1.5" aria-hidden />{t('finance.btn.addSale')}</Button>}
                bordered={false}
                className="py-16"
              />
            ) : (
              <><div className="space-y-3 p-3 sm:hidden">{sales.map((s)=><article key={s.id} className="rounded-xl border p-3"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="break-words font-semibold">{s.customer||'—'}</p><p className="mt-1 text-xs text-muted-foreground">{s.date}</p><div className="mt-2 flex flex-wrap items-center gap-2"><Badge variant={s.payment_status==='Paid'?'success':s.payment_status==='Overdue'?'danger':'neutral'}>{t(`finance.payment.${s.payment_status}`,s.payment_status)}</Badge><span className="text-xs text-muted-foreground">{Number(s.litres).toFixed(0)} L · {cur} {Number(s.price_per_litre).toFixed(0)}/L</span></div></div><p className="shrink-0 text-right font-semibold tabular-nums">{cur} {Number(s.total).toLocaleString()}</p></div><div className="mt-3 flex justify-end gap-2 border-t pt-2"><Button type="button" variant="outline" size="sm" className="min-h-10" onClick={()=>setEditSale(s)}><Pencil className="mr-1.5 h-3.5 w-3.5"/>{t('common.edit')}</Button><Button type="button" variant="ghost" size="sm" className="min-h-10 text-danger-700" onClick={()=>setDeleteSale(s)}><Trash2 className="mr-1.5 h-3.5 w-3.5"/>{t('common.delete')}</Button></div></article>)}</div><div className="hidden overflow-x-auto sm:block"><table className="w-full text-sm"><thead><tr className="border-b bg-muted/50"><th className="px-4 py-2.5 text-left">{t('common.date')}</th><th className="px-4 py-2.5 text-left">{t('finance.col.customer')}</th><th className="hidden px-4 py-2.5 text-right sm:table-cell">{t('finance.col.litres')}</th><th className="hidden px-4 py-2.5 text-right sm:table-cell">{t('finance.col.pricePerLitre')}</th><th className="px-4 py-2.5 text-right">{t('common.total')}</th><th className="px-4 py-2.5 text-left">{t('common.status')}</th><th/></tr></thead><tbody>{sales.map((s)=><tr key={s.id} className="border-b"><td className="px-4 py-2.5">{s.date}</td><td className="px-4 py-2.5 font-medium">{s.customer||'—'}</td><td className="hidden px-4 py-2.5 text-right sm:table-cell">{Number(s.litres).toFixed(0)}L</td><td className="hidden px-4 py-2.5 text-right sm:table-cell">{cur} {Number(s.price_per_litre).toFixed(0)}</td><td className="px-4 py-2.5 text-right font-semibold">{cur} {Number(s.total).toLocaleString()}</td><td className="px-4 py-2.5"><Badge variant={s.payment_status==='Paid'?'success':s.payment_status==='Overdue'?'danger':'neutral'}>{t(`finance.payment.${s.payment_status}`,s.payment_status)}</Badge></td><td className="whitespace-nowrap px-4 py-2.5 text-right"><button onClick={()=>setEditSale(s)} aria-label={t('common.edit')} className="inline-flex h-9 w-9 items-center justify-center"><Pencil className="h-3.5 w-3.5"/></button><button onClick={()=>setDeleteSale(s)} aria-label={t('common.delete')} className="inline-flex h-9 w-9 items-center justify-center"><Trash2 className="h-3.5 w-3.5"/></button></td></tr>)}</tbody></table></div></>
            )}
          </CardContent>
        </Card>
      )}

      {/* Edit Expense Dialog */}
      <Dialog open={!!editExpense} onOpenChange={(open) => !open && setEditExpense(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
          <DialogHeader><DialogTitle>{t('finance.editExpenseTitle')}</DialogTitle></DialogHeader>
          {editExpense && <EditExpenseDialog expense={editExpense} farmId={farm.id} onSaved={() => { setEditExpense(null); fetchAll(); }} />}
        </DialogContent>
      </Dialog>

      {/* Edit Sale Dialog */}
      <Dialog open={!!editSale} onOpenChange={(open) => !open && setEditSale(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
          <DialogHeader><DialogTitle>{t('finance.editSaleTitle')}</DialogTitle></DialogHeader>
          {editSale && <EditSaleDialog sale={editSale} farmId={farm.id} onSaved={() => { setEditSale(null); fetchAll(); }} />}
        </DialogContent>
      </Dialog>

      {/* Delete Expense Confirmation */}
      <Dialog open={!!deleteExpense} onOpenChange={(open) => !open && setDeleteExpense(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
          <DialogHeader><DialogTitle>{t('finance.deleteExpenseTitle')}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            {t('finance.deleteExpenseBody', { category: deleteExpense ? t(`finance.cat.${deleteExpense.category}`, deleteExpense.category) : '', currency: cur, amount: Number(deleteExpense?.amount || 0).toLocaleString(), date: deleteExpense?.date ?? '' })}
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setDeleteExpense(null)}>{t('common.cancel')}</Button>
            <Button variant="destructive" onClick={async () => {
              if (!deleteExpense) return;
              await supabase.from('expenses').delete().eq('id', deleteExpense.id);
              await logAudit({ farmId: farm.id, tableName: 'expenses', recordId: deleteExpense.id, action: 'DELETE', previousValue: { ...deleteExpense } });
              setDeleteExpense(null);
              fetchAll();
            }}>
              <Trash2 className="h-4 w-4 mr-1.5" /> {t('common.delete')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Sale Confirmation */}
      <Dialog open={!!deleteSale} onOpenChange={(open) => !open && setDeleteSale(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
          <DialogHeader><DialogTitle>{t('finance.deleteSaleTitle')}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            {t('finance.deleteSaleBody', { litres: Number(deleteSale?.litres || 0).toFixed(0), customer: deleteSale?.customer || '—', date: deleteSale?.date ?? '' })}
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setDeleteSale(null)}>{t('common.cancel')}</Button>
            <Button variant="destructive" onClick={async () => {
              if (!deleteSale) return;
              await supabase.from('milk_sales').delete().eq('id', deleteSale.id);
              await logAudit({ farmId: farm.id, tableName: 'milk_sales', recordId: deleteSale.id, action: 'DELETE', previousValue: { ...deleteSale } });
              setDeleteSale(null);
              fetchAll();
            }}>
              <Trash2 className="h-4 w-4 mr-1.5" /> {t('common.delete')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function AddExpenseDialog({ farmId, onAdded }: { farmId: string; onAdded: () => void }) {
  const { t } = usePreferences();
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [category, setCategory] = useState('Feed');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pendingIssues, setPendingIssues] = useState<ValidationIssue[]>([]);

  const doInsert = async (reason: string) => {
    const { data: inserted, error: insertError } = await supabase.from('expenses').insert({
      farm_id: farmId,
      date,
      category,
      description: description.trim(),
      amount: parseFloat(amount),
    }).select('id').single();
    if (insertError) {
      setError(insertError.message);
      setLoading(false);
      return;
    }
    await logAudit({ farmId, tableName: 'expenses', recordId: inserted?.id, action: 'INSERT', newValue: { date, category, amount } });
    setLoading(false);
    onAdded();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || parseFloat(amount) <= 0) {
      setError(t('finance.err.amount'));
      return;
    }
    setLoading(true);
    setError('');
    const result = await validateExpense({ farmId, date, category, amount });
    if (!result.canProceed) {
      setError(result.issues.filter((i) => i.level === 'BLOCK').map((i) => i.message).join(' '));
      setLoading(false);
      return;
    }
    if (result.requiresConfirmation) {
      setPendingIssues(result.issues);
      setLoading(false);
      return;
    }
    await doInsert('');
  };

  const handleConfirm = async (reason: string) => {
    setPendingIssues([]);
    setLoading(true);
    await doInsert(reason);
  };

  return (
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{t('finance.addExpenseTitle')}</DialogTitle>
      </DialogHeader>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="date">{t('common.date')}</Label>
            <Input id="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="category">{t('finance.label.category')}</Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {expenseCategories.map((c) => <SelectItem key={c} value={c}>{t(`finance.cat.${c}`, c)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="description">{t('finance.label.description')}</Label>
          <Input id="description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Dairy meal 50kg x 10 bags" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="amount">{t('finance.label.amount')}</Label>
          <Input id="amount" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="32000" required />
        </div>
        {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
        <Button type="submit" className="w-full" disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : t('finance.saveExpense')}
        </Button>
      </form>
      <ValidationConfirmDialog
        open={pendingIssues.length > 0}
        issues={pendingIssues}
        onConfirm={handleConfirm}
        onCancel={() => setPendingIssues([])}
        loading={loading}
        title={t('finance.reviewExpense')}
      />
    </DialogContent>
  );
}

function AddSaleDialog({ farmId, onAdded }: { farmId: string; onAdded: () => void }) {
  const { t } = usePreferences();
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [customer, setCustomer] = useState('');
  const [litres, setLitres] = useState('');
  const [pricePerLitre, setPricePerLitre] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('Paid');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pendingIssues, setPendingIssues] = useState<ValidationIssue[]>([]);

  const total = litres && pricePerLitre ? (parseFloat(litres) * parseFloat(pricePerLitre)).toLocaleString() : '0';

  const doInsert = async (reason: string) => {
    const { data: inserted, error: insertError } = await supabase.from('milk_sales').insert({
      farm_id: farmId,
      date,
      customer: customer.trim(),
      litres: parseFloat(litres),
      price_per_litre: parseFloat(pricePerLitre),
      payment_status: paymentStatus,
    }).select('id').single();
    if (insertError) {
      setError(insertError.message);
      setLoading(false);
      return;
    }
    await logAudit({ farmId, tableName: 'milk_sales', recordId: inserted?.id, action: 'INSERT', newValue: { date, customer, litres, pricePerLitre, paymentStatus } });
    setLoading(false);
    onAdded();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!litres || parseFloat(litres) <= 0 || !pricePerLitre || parseFloat(pricePerLitre) <= 0) {
      setError(t('finance.err.litresPrice'));
      return;
    }
    setLoading(true);
    setError('');
    const result = await validateSale({ farmId, date, litres, pricePerLitre });
    if (!result.canProceed) {
      setError(result.issues.filter((i) => i.level === 'BLOCK').map((i) => i.message).join(' '));
      setLoading(false);
      return;
    }
    if (result.requiresConfirmation) {
      setPendingIssues(result.issues);
      setLoading(false);
      return;
    }
    await doInsert('');
  };

  const handleConfirm = async (reason: string) => {
    setPendingIssues([]);
    setLoading(true);
    await doInsert(reason);
  };

  return (
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{t('finance.addSaleTitle')}</DialogTitle>
      </DialogHeader>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="date">{t('common.date')}</Label>
            <Input id="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="customer">{t('finance.label.customer')}</Label>
            <Input id="customer" value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Brookside Dairy" />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="litres">{t('finance.label.litres')}</Label>
            <Input id="litres" type="number" value={litres} onChange={(e) => setLitres(e.target.value)} placeholder="2012" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="price">{t('finance.label.pricePerLitre')}</Label>
            <Input id="price" type="number" value={pricePerLitre} onChange={(e) => setPricePerLitre(e.target.value)} placeholder="50" required />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="status">{t('finance.label.paymentStatus')}</Label>
          <Select value={paymentStatus} onValueChange={setPaymentStatus}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {paymentStatuses.map((s) => <SelectItem key={s} value={s}>{t(`finance.payment.${s}`, s)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="rounded-lg bg-muted/50 p-3 flex items-center justify-between">
          <span className="text-sm text-muted-foreground">{t('common.total')}</span>
          <span className="font-display text-lg font-bold">{total}</span>
        </div>
        {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
        <Button type="submit" className="w-full" disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : t('finance.saveSale')}
        </Button>
      </form>
      <ValidationConfirmDialog
        open={pendingIssues.length > 0}
        issues={pendingIssues}
        onConfirm={handleConfirm}
        onCancel={() => setPendingIssues([])}
        loading={loading}
        title={t('finance.reviewSale')}
      />
    </DialogContent>
  );
}

function EditExpenseDialog({ expense, farmId, onSaved }: { expense: Expense; farmId: string; onSaved: () => void }) {
  const { t } = usePreferences();
  const [date, setDate] = useState(expense.date);
  const [category, setCategory] = useState(expense.category);
  const [description, setDescription] = useState(expense.description || '');
  const [amount, setAmount] = useState(String(expense.amount));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || parseFloat(amount) <= 0) { setError(t('finance.err.amount')); return; }
    setLoading(true);
    setError('');
    const prev = { ...expense };
    const { error: updateError } = await supabase.from('expenses').update({
      date,
      category,
      description: description.trim(),
      amount: parseFloat(amount),
    }).eq('id', expense.id);
    if (updateError) {
      setError(updateError.message);
      setLoading(false);
      return;
    }
    await logAudit({ farmId, tableName: 'expenses', recordId: expense.id, action: 'UPDATE', previousValue: prev, newValue: { date, category, amount: parseFloat(amount) } });
    setLoading(false);
    onSaved();
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="edit-date">{t('common.date')}</Label>
          <Input id="edit-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="edit-category">{t('finance.label.category')}</Label>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {expenseCategories.map((c) => <SelectItem key={c} value={c}>{t(`finance.cat.${c}`, c)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="edit-desc">{t('finance.label.description')}</Label>
        <Input id="edit-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="edit-amount">{t('finance.label.amountPlain')}</Label>
        <Input id="edit-amount" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} required />
      </div>
      {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
      <Button type="submit" className="w-full" disabled={loading}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4 mr-1.5" />}
        {t('finance.saveChanges')}
      </Button>
    </form>
  );
}

function EditSaleDialog({ sale, farmId, onSaved }: { sale: Sale; farmId: string; onSaved: () => void }) {
  const { t } = usePreferences();
  const [date, setDate] = useState(sale.date);
  const [customer, setCustomer] = useState(sale.customer);
  const [litres, setLitres] = useState(String(sale.litres));
  const [pricePerLitre, setPricePerLitre] = useState(String(sale.price_per_litre));
  const [paymentStatus, setPaymentStatus] = useState(sale.payment_status);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pendingIssues, setPendingIssues] = useState<ValidationIssue[]>([]);

  const total = litres && pricePerLitre ? (parseFloat(litres) * parseFloat(pricePerLitre)).toLocaleString() : '0';

  const doUpdate = async (reason: string) => {
    const prev = { ...sale };
    const { error: updateError } = await supabase.from('milk_sales').update({
      date,
      customer: customer.trim(),
      litres: parseFloat(litres),
      price_per_litre: parseFloat(pricePerLitre),
      total: parseFloat(litres) * parseFloat(pricePerLitre),
      payment_status: paymentStatus,
    }).eq('id', sale.id);
    if (updateError) {
      setError(updateError.message);
      setLoading(false);
      return;
    }
    await logAudit({ farmId, tableName: 'milk_sales', recordId: sale.id, action: 'UPDATE', previousValue: prev, newValue: { date, customer, litres, pricePerLitre, paymentStatus }, reason });
    setLoading(false);
    onSaved();
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!litres || parseFloat(litres) <= 0 || !pricePerLitre || parseFloat(pricePerLitre) <= 0) {
      setError(t('finance.err.litresPrice'));
      return;
    }
    setLoading(true);
    setError('');
    const result = await validateSale({ farmId, date, litres, pricePerLitre, excludeSaleId: sale.id });
    if (!result.canProceed) {
      setError(result.issues.filter((i) => i.level === 'BLOCK').map((i) => i.message).join(' '));
      setLoading(false);
      return;
    }
    if (result.requiresConfirmation) {
      setPendingIssues(result.issues);
      setLoading(false);
      return;
    }
    await doUpdate('');
  };

  const handleConfirm = async (reason: string) => {
    setPendingIssues([]);
    setLoading(true);
    await doUpdate(reason);
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="edit-sale-date">{t('common.date')}</Label>
          <Input id="edit-sale-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="edit-customer">{t('finance.label.customer')}</Label>
          <Input id="edit-customer" value={customer} onChange={(e) => setCustomer(e.target.value)} />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="edit-litres">{t('finance.label.litresPlain')}</Label>
          <Input id="edit-litres" type="number" value={litres} onChange={(e) => setLitres(e.target.value)} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="edit-price">{t('finance.label.pricePerLitrePlain')}</Label>
          <Input id="edit-price" type="number" value={pricePerLitre} onChange={(e) => setPricePerLitre(e.target.value)} required />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="edit-status">{t('finance.label.paymentStatus')}</Label>
        <Select value={paymentStatus} onValueChange={setPaymentStatus}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            {paymentStatuses.map((s) => <SelectItem key={s} value={s}>{t(`finance.payment.${s}`, s)}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="rounded-lg bg-muted/50 p-3 flex items-center justify-between">
        <span className="text-sm text-muted-foreground">{t('common.total')}</span>
        <span className="font-display text-lg font-bold">{total}</span>
      </div>
      {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
      <Button type="submit" className="w-full" disabled={loading}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4 mr-1.5" />}
        {t('finance.saveChanges')}
      </Button>
      <ValidationConfirmDialog
        open={pendingIssues.length > 0}
        issues={pendingIssues}
        onConfirm={handleConfirm}
        onCancel={() => setPendingIssues([])}
        loading={loading}
        title={t('finance.reviewSale')}
      />
    </form>
  );
}
