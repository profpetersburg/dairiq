'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  ShieldCheck, AlertTriangle, AlertCircle, Info, Loader2,
  TrendingUp, TrendingDown, ClipboardList, CheckCircle2,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/lib/supabase';
import { useFarm } from '@/lib/farm-context';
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
        found.push({ id: a.id + '-name', severity: 'info', category: 'Incomplete Record', message: `Animal ${a.tag} has no name recorded.`, recordId: a.id, tableName: 'animals' });
      }
      // Missing birth date
      if (!a.birth_date) {
        found.push({ id: a.id + '-birth', severity: 'info', category: 'Missing Data', message: `Animal ${a.tag} has no birth date — age and breeding checks cannot be validated.`, recordId: a.id, tableName: 'animals' });
      }
      // Missing breed
      if (!a.breed || a.breed.trim() === '') {
        found.push({ id: a.id + '-breed', severity: 'info', category: 'Missing Data', message: `Animal ${a.tag} has no breed specified.`, recordId: a.id, tableName: 'animals' });
      }
      // Weight zero or negative
      if (a.weight !== null && a.weight !== undefined && a.weight <= 0) {
        found.push({ id: a.id + '-weight', severity: 'warning', category: 'Invalid Data', message: `Animal ${a.tag} has weight of ${a.weight}kg — this may be unrecorded.`, recordId: a.id, tableName: 'animals' });
      }
      // Lactating but no milk
      if (a.status === 'Lactating' && (a.today_milk === 0 || a.today_milk === null)) {
        found.push({ id: a.id + '-nomilk', severity: 'warning', category: 'Inconsistent State', message: `Animal ${a.tag} is marked Lactating but has no milk recorded today.`, recordId: a.id, tableName: 'animals' });
      }
      // Pregnant but no expected calving
      if (a.pregnant && !a.expected_calving) {
        found.push({ id: a.id + '-nocalving', severity: 'warning', category: 'Inconsistent State', message: `Animal ${a.tag} is marked pregnant but has no expected calving date.`, recordId: a.id, tableName: 'animals' });
      }
    });

    // ============ MILK CHECKS ============
    milk.forEach((m: any) => {
      if (m.litres <= 0) {
        found.push({ id: m.id + '-litres', severity: 'critical', category: 'Invalid Data', message: `Milk record on ${m.date} has ${m.litres}L — zero or negative.`, recordId: m.id, tableName: 'milk_records' });
      }
      if (m.litres > 60) {
        found.push({ id: m.id + '-high', severity: 'warning', category: 'Anomaly', message: `Milk record of ${m.litres}L on ${m.date} is unusually high for a single session.`, recordId: m.id, tableName: 'milk_records' });
      }
    });

    // ============ HEALTH CHECKS ============
    health.forEach((h: any) => {
      if (h.status === 'Active' && h.withdrawal_end) {
        const wdEnd = new Date(h.withdrawal_end);
        const now = new Date();
        if (wdEnd < now) {
          found.push({ id: h.id + '-wd', severity: 'warning', category: 'Stale Withdrawal', message: `Active treatment has a withdrawal end date of ${h.withdrawal_end} that has passed. Update the status to Cleared.`, recordId: h.id, tableName: 'health_events' });
        }
      }
    });

    // ============ BREEDING CHECKS ============
    breeding.forEach((b: any) => {
      if (b.event_type === 'Pregnancy Check' && (!b.details || b.details.trim() === '')) {
        found.push({ id: b.id + '-details', severity: 'info', category: 'Incomplete Record', message: `Pregnancy check on ${b.date} has no result details (positive/negative).`, recordId: b.id, tableName: 'breeding_events' });
      }
    });

    // ============ FINANCE CHECKS ============
    expenses.forEach((e: any) => {
      if (e.amount <= 0) {
        found.push({ id: e.id + '-amount', severity: 'critical', category: 'Invalid Data', message: `Expense on ${e.date} (${e.category}) has amount of ${e.amount}.`, recordId: e.id, tableName: 'expenses' });
      }
    });

    sales.forEach((s: any) => {
      if (s.litres <= 0) {
        found.push({ id: s.id + '-litres', severity: 'critical', category: 'Invalid Data', message: `Milk sale on ${s.date} has ${s.litres}L.`, recordId: s.id, tableName: 'milk_sales' });
      }
      if (s.payment_status === 'Pending' || s.payment_status === 'Overdue') {
        const saleDate = new Date(s.date);
        const daysAgo = Math.floor((Date.now() - saleDate.getTime()) / (1000 * 60 * 60 * 24));
        if (daysAgo > 30) {
          found.push({ id: s.id + '-unpaid', severity: 'warning', category: 'Outstanding Payment', message: `Sale of ${s.litres}L on ${s.date} is still ${s.payment_status} after ${daysAgo} days.`, recordId: s.id, tableName: 'milk_sales' });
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
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <ShieldCheck className="h-12 w-12 text-muted-foreground mb-4" />
        <p className="text-muted-foreground">Create a farm to view data quality.</p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <ShieldCheck className="h-12 w-12 text-muted-foreground mb-4" />
        <h2 className="font-display text-xl font-semibold mb-2">Access Restricted</h2>
        <p className="text-muted-foreground">You need Owner or Admin access to view the Data Quality Centre.</p>
      </div>
    );
  }

  const score = stats.total > 0 ? Math.round((stats.valid / stats.total) * 1000) / 10 : 100;
  const scoreColor = score >= 90 ? 'text-success' : score >= 70 ? 'text-warning' : 'text-destructive';

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <div>
        <h1 className="font-display text-2xl font-bold flex items-center gap-2">
          <ShieldCheck className="h-6 w-6 text-primary" />
          Data Quality Centre
        </h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          Monitor and maintain the integrity of your farm data
        </p>
      </div>

      {/* Score Card */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-col sm:flex-row items-center gap-6">
            <div className="text-center">
              <p className="text-xs font-medium text-muted-foreground mb-1">FARM DATA QUALITY</p>
              <p className={cn('font-display text-5xl font-bold', scoreColor)}>{score.toFixed(1)}%</p>
            </div>
            <div className="flex-1 w-full space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg bg-destructive/5 border border-destructive/20 p-3 text-center">
                  <p className="font-display text-2xl font-bold text-destructive">{stats.critical}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Critical</p>
                </div>
                <div className="rounded-lg bg-warning/5 border border-warning/20 p-3 text-center">
                  <p className="font-display text-2xl font-bold text-warning">{stats.warning}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Warnings</p>
                </div>
                <div className="rounded-lg bg-muted/50 border border-border p-3 text-center">
                  <p className="font-display text-2xl font-bold text-muted-foreground">{stats.incomplete}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Incomplete</p>
                </div>
                <div className="rounded-lg bg-success/5 border border-success/20 p-3 text-center">
                  <p className="font-display text-2xl font-bold text-success">{stats.valid}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Valid Records</p>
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
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-muted-foreground" />
            <p className="text-xs font-medium text-muted-foreground">Audit Entries</p>
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{auditCount}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-muted-foreground" />
            <p className="text-xs font-medium text-muted-foreground">Validation Overrides</p>
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{overrides}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-muted-foreground" />
            <p className="text-xs font-medium text-muted-foreground">Total Records</p>
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{stats.total}</p>
        </Card>
      </div>

      {/* Issues List */}
      {loading ? (
        <div className="space-y-2">
          {[...Array(4)].map((_, i) => <div key={i} className="h-16 rounded-lg bg-muted animate-pulse" />)}
        </div>
      ) : issues.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <CheckCircle2 className="h-12 w-12 text-success mb-4" />
            <p className="font-medium">No data quality issues detected</p>
            <p className="text-sm text-muted-foreground mt-1">Your farm data is looking clean.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          <h2 className="font-display text-lg font-semibold pt-2">Issues Found ({issues.length})</h2>
          {issues.map((issue) => (
            <Card key={issue.id} className="p-3">
              <div className="flex items-start gap-3">
                {issue.severity === 'critical' && <AlertTriangle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />}
                {issue.severity === 'warning' && <AlertCircle className="h-5 w-5 text-warning shrink-0 mt-0.5" />}
                {issue.severity === 'info' && <Info className="h-5 w-5 text-muted-foreground shrink-0 mt-0.5" />}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge
                      variant={issue.severity === 'critical' ? 'destructive' : issue.severity === 'warning' ? 'secondary' : 'outline'}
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
