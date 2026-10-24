'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  ShieldCheck, AlertTriangle, AlertCircle, Info,
  ClipboardList, CheckCircle2,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/ui/page-header';
import { StatTile } from '@/components/ui/stat-tile';
import { EmptyState } from '@/components/ui/empty-state';
import { supabase } from '@/lib/supabase';
import { useFarm } from '@/lib/farm-context';
import { usePreferences } from '@/lib/preferences-context';
import { cn } from '@/lib/utils';

type Issue = {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  category: string;
  message: string;
  recordId?: string;
  tableName?: string;
};

export default function DataQualityPage() {
  const { t } = usePreferences();
  const { farm, isAdmin } = useFarm();
  const [issues, setIssues] = useState<Issue[]>([]);
  const [stats, setStats] = useState({ total: 0, valid: 0, critical: 0, warning: 0, incomplete: 0 });
  const [loading, setLoading] = useState(true);
  const [overrides, setOverrides] = useState(0);
  const [auditCount, setAuditCount] = useState(0);

  const fetchAll = useCallback(async () => {
    if (!farm) return;
    setLoading(true);

    const [animalsRes, milkRes, healthRes, breedingRes, expensesRes, salesRes, overridesRes, auditRes] = await Promise.all([
      supabase.from('animals').select('*').eq('farm_id', farm.id),
      supabase.from('milk_records').select('*').eq('farm_id', farm.id).order('date', { ascending: false }).limit(100),
      supabase.from('health_events').select('*').eq('farm_id', farm.id).order('date', { ascending: false }).limit(100),
      supabase.from('breeding_events').select('*').eq('farm_id', farm.id).order('date', { ascending: false }).limit(100),
      supabase.from('expenses').select('*').eq('farm_id', farm.id).limit(100),
      supabase.from('milk_sales').select('*').eq('farm_id', farm.id).limit(100),
      supabase.from('validation_overrides').select('id', { count: 'exact' }).eq('farm_id', farm.id),
      supabase.from('audit_log').select('id', { count: 'exact' }).eq('farm_id', farm.id),
    ]);

    const animals = animalsRes.data || [];
    const milk = milkRes.data || [];
    const health = healthRes.data || [];
    const breeding = breedingRes.data || [];
    const expenses = expensesRes.data || [];
    const sales = salesRes.data || [];

    setOverrides(overridesRes.count || 0);
    setAuditCount(auditRes.count || 0);

    const found: Issue[] = [];

    // ============ ANIMAL CHECKS ============
    const tagMap = new Map<string, number>();
    animals.forEach((a: any) => {
      const key = a.tag?.toLowerCase().trim();
      tagMap.set(key, (tagMap.get(key) || 0) + 1);
    });

    animals.forEach((a: any) => {
      // Missing name
      if (!a.name || a.name.trim() === '') {
        found.push({ id: a.id + '-name', severity: 'info', category: t('dataQuality.category.incompleteRecord'), message: t('dataQuality.issue.animalNoName', { tag: a.tag }), recordId: a.id, tableName: 'animals' });
      }
      // Missing birth date
      if (!a.birth_date) {
        found.push({ id: a.id + '-birth', severity: 'info', category: t('dataQuality.category.missingData'), message: t('dataQuality.issue.animalNoBirth', { tag: a.tag }), recordId: a.id, tableName: 'animals' });
      }
      // Missing breed
      if (!a.breed || a.breed.trim() === '') {
        found.push({ id: a.id + '-breed', severity: 'info', category: t('dataQuality.category.missingData'), message: t('dataQuality.issue.animalNoBreed', { tag: a.tag }), recordId: a.id, tableName: 'animals' });
      }
      // Weight zero or negative
      if (a.weight !== null && a.weight !== undefined && a.weight <= 0) {
        found.push({ id: a.id + '-weight', severity: 'warning', category: t('dataQuality.category.invalidData'), message: t('dataQuality.issue.animalWeight', { tag: a.tag, weight: a.weight }), recordId: a.id, tableName: 'animals' });
      }
      // Lactating but no milk
      if (a.status === 'Lactating' && (a.today_milk === 0 || a.today_milk === null)) {
        found.push({ id: a.id + '-nomilk', severity: 'warning', category: t('dataQuality.category.inconsistentState'), message: t('dataQuality.issue.animalLactatingNoMilk', { tag: a.tag }), recordId: a.id, tableName: 'animals' });
      }
      // Pregnant but no expected calving
      if (a.pregnant && !a.expected_calving) {
        found.push({ id: a.id + '-nocalving', severity: 'warning', category: t('dataQuality.category.inconsistentState'), message: t('dataQuality.issue.animalPregnantNoCalving', { tag: a.tag }), recordId: a.id, tableName: 'animals' });
      }
    });

    // ============ MILK CHECKS ============
    milk.forEach((m: any) => {
      if (m.litres <= 0) {
        found.push({ id: m.id + '-litres', severity: 'critical', category: t('dataQuality.category.invalidData'), message: t('dataQuality.issue.milkNonPositive', { date: m.date, litres: m.litres }), recordId: m.id, tableName: 'milk_records' });
      }
      if (m.litres > 60) {
        found.push({ id: m.id + '-high', severity: 'warning', category: t('dataQuality.category.anomaly'), message: t('dataQuality.issue.milkHigh', { litres: m.litres, date: m.date }), recordId: m.id, tableName: 'milk_records' });
      }
    });

    // ============ HEALTH CHECKS ============
    health.forEach((h: any) => {
      if (h.status === 'Active' && h.withdrawal_end) {
        const wdEnd = new Date(h.withdrawal_end);
        const now = new Date();
        if (wdEnd < now) {
          found.push({ id: h.id + '-wd', severity: 'warning', category: t('dataQuality.category.staleWithdrawal'), message: t('dataQuality.issue.staleWithdrawal', { date: h.withdrawal_end }), recordId: h.id, tableName: 'health_events' });
        }
      }
    });

    // ============ BREEDING CHECKS ============
    breeding.forEach((b: any) => {
      if (b.event_type === 'Pregnancy Check' && (!b.details || b.details.trim() === '')) {
        found.push({ id: b.id + '-details', severity: 'info', category: t('dataQuality.category.incompleteRecord'), message: t('dataQuality.issue.pregnancyNoDetails', { date: b.date }), recordId: b.id, tableName: 'breeding_events' });
      }
    });

    // ============ FINANCE CHECKS ============
    expenses.forEach((e: any) => {
      if (e.amount <= 0) {
        found.push({ id: e.id + '-amount', severity: 'critical', category: t('dataQuality.category.invalidData'), message: t('dataQuality.issue.expenseAmount', { date: e.date, category: e.category, amount: e.amount }), recordId: e.id, tableName: 'expenses' });
      }
    });

    sales.forEach((s: any) => {
      if (s.litres <= 0) {
        found.push({ id: s.id + '-litres', severity: 'critical', category: t('dataQuality.category.invalidData'), message: t('dataQuality.issue.saleLitres', { date: s.date, litres: s.litres }), recordId: s.id, tableName: 'milk_sales' });
      }
      if (s.payment_status === 'Pending' || s.payment_status === 'Overdue') {
        const saleDate = new Date(s.date);
        const daysAgo = Math.floor((Date.now() - saleDate.getTime()) / (1000 * 60 * 60 * 24));
        if (daysAgo > 30) {
          found.push({ id: s.id + '-unpaid', severity: 'warning', category: t('dataQuality.category.outstandingPayment'), message: t('dataQuality.issue.saleOutstanding', { litres: s.litres, date: s.date, status: s.payment_status, days: daysAgo }), recordId: s.id, tableName: 'milk_sales' });
        }
      }
    });

    setIssues(found);

    const totalRecords = animals.length + milk.length + health.length + breeding.length + expenses.length + sales.length;
    const critical = found.filter((i) => i.severity === 'critical').length;
    const warning = found.filter((i) => i.severity === 'warning').length;
    const incomplete = found.filter((i) => i.severity === 'info').length;
    const affectedRecordIds = new Set(found.map((i) => i.recordId).filter(Boolean));
    const valid = Math.max(0, totalRecords - affectedRecordIds.size);

    setStats({ total: totalRecords, valid, critical, warning, incomplete });
    setLoading(false);
  }, [farm]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  if (!farm) {
    return (
      <EmptyState icon={ShieldCheck} title={t('dataQuality.noFarm')} bordered={false} className="py-20" />
    );
  }

  if (!isAdmin) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-brand-50">
          <ShieldCheck className="h-6 w-6 text-brand-700" aria-hidden />
        </span>
        <h2 className="font-display text-xl font-semibold mb-2">{t('dataQuality.accessRestricted')}</h2>
        <p className="text-muted-foreground">{t('dataQuality.accessBody')}</p>
      </div>
    );
  }

  const score = stats.total > 0 ? Math.round((stats.valid / stats.total) * 1000) / 10 : 100;
  const scoreColor = score >= 90 ? 'text-leaf-700' : score >= 70 ? 'text-gold-700' : 'text-danger-600';

  return (
    <div className="space-y-4 max-w-shell mx-auto">
      <PageHeader title={t('dataQuality.title')} description={t('dataQuality.subtitle')} />

      {/* Score Card */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-col sm:flex-row items-center gap-6">
            <div className="text-center">
              <p className="text-xs font-medium text-muted-foreground mb-1">{t('dataQuality.scoreLabel')}</p>
              <p className={cn('font-display text-5xl font-bold', scoreColor)}>{score.toFixed(1)}%</p>
            </div>
            <div className="flex-1 w-full space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-tile bg-danger-50 border border-danger-500/25 p-3 text-center">
                  <p className="font-display text-2xl font-bold text-danger-600" data-numeric>{stats.critical}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{t('dataQuality.critical')}</p>
                </div>
                <div className="rounded-tile bg-gold-50 border border-gold-500/30 p-3 text-center">
                  <p className="font-display text-2xl font-bold text-gold-700" data-numeric>{stats.warning}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{t('dataQuality.warnings')}</p>
                </div>
                <div className="rounded-tile bg-muted/50 border border-border p-3 text-center">
                  <p className="font-display text-2xl font-bold text-muted-foreground" data-numeric>{stats.incomplete}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{t('dataQuality.incomplete')}</p>
                </div>
                <div className="rounded-tile bg-leaf-50 border border-leaf-200 p-3 text-center">
                  <p className="font-display text-2xl font-bold text-leaf-700" data-numeric>{stats.valid}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{t('dataQuality.validRecords')}</p>
                </div>
              </div>
              <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${score}%` }} />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Audit Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <StatTile label={t('dataQuality.auditEntries')} value={auditCount} icon={ClipboardList} tone="primary" />
        <StatTile label={t('dataQuality.validationOverrides')} value={overrides} icon={AlertCircle} tone="warning" />
        <StatTile label={t('dataQuality.totalRecords')} value={stats.total} icon={CheckCircle2} tone="info" />
      </div>

      {/* Issues List */}
      {loading ? (
        <div className="space-y-2" aria-busy="true">
          {[...Array(4)].map((_, i) => <div key={i} className="h-16 rounded-tile bg-muted animate-pulse" />)}
        </div>
      ) : issues.length === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title={t('dataQuality.noIssues')}
          description={t('dataQuality.noIssuesBody')}
          bordered={false}
          className="py-16"
        />
      ) : (
        <div className="space-y-2">
          <h2 className="font-display text-lg font-semibold pt-2">{t('dataQuality.issuesFound', { count: issues.length })}</h2>
          {issues.map((issue) => (
            <Card key={issue.id} className="p-3">
              <div className="flex items-start gap-3">
                {issue.severity === 'critical' && <AlertTriangle className="h-5 w-5 text-danger-600 shrink-0 mt-0.5" aria-hidden />}
                {issue.severity === 'warning' && <AlertCircle className="h-5 w-5 text-gold-700 shrink-0 mt-0.5" aria-hidden />}
                {issue.severity === 'info' && <Info className="h-5 w-5 text-muted-foreground shrink-0 mt-0.5" aria-hidden />}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge
                      variant={issue.severity === 'critical' ? 'danger' : issue.severity === 'warning' ? 'warning' : 'neutral'}
                      className="text-xs"
                    >
                      {issue.category}
                    </Badge>
                    {issue.tableName && (
                      <Badge variant="outline" className="text-xs">{issue.tableName}</Badge>
                    )}
                  </div>
                  <p className="text-sm mt-1">{issue.message}</p>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
