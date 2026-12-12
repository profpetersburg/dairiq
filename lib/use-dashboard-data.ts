'use client';

import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { useFarm } from '@/lib/farm-context';

export type DashboardData = {
  animalCount: number;
  activeAnimalCount: number;
  lactatingCount: number;
  milkRecordingAnimalCount: number;
  pregnantCount: number;
  sickCount: number;
  feedInventoryCount: number;
  lowStockFeedCount: number;
  todayMilkTotal: number;
  weekMilkTotal: number;
  monthMilkTotal: number;
  mtdIncome: number;
  mtdExpenses: number;
  estimatedProfit: number;
  recentMilk: { date: string; litres: number }[];
  recentHealth: { id: string; date: string; tag: string; name: string; event_type: string; status: string; withdrawal_end: string | null }[];
  recentTasks: { id: string; title: string; due_date: string | null; priority: string; status: string }[];
  topProducers: { tag: string; name: string; today_milk: number; avg_milk: number }[];
  alerts: { severity: string; title: string; detail: string }[];
};

function localDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function dateStr(d: Date): string {
  return localDateStr(d);
}

function getLast7Days(): string[] {
  const days: string[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - i);
    days.push(dateStr(d));
  }
  return days;
}

export function useDashboardData() {
  const { farm } = useFarm();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchData = useCallback(async () => {
    if (!farm) {
      setData(null);
      setLoading(false);
      return;
    }
    setLoading(true);

    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const today = dateStr(now);
    const sevenDays = getLast7Days();
    const weekAgo = sevenDays[0];
    const monthStart = dateStr(new Date(now.getFullYear(), now.getMonth(), 1));

    const [animalsRes, milkRes, monthMilkRes, todayMilkRes, expensesRes, salesRes, healthRes, tasksRes, feedRes] = await Promise.all([
      supabase.from('animals').select('*').eq('farm_id', farm.id),
      supabase.from('milk_records').select('date, litres').eq('farm_id', farm.id).gte('date', weekAgo).order('date', { ascending: true }),
      supabase.from('milk_records').select('litres').eq('farm_id', farm.id).gte('date', monthStart),
      supabase.from('milk_records').select('litres, animal_id').eq('farm_id', farm.id).eq('date', today),
      supabase.from('expenses').select('amount').eq('farm_id', farm.id).gte('date', monthStart),
      supabase.from('milk_sales').select('total, litres, price_per_litre').eq('farm_id', farm.id).gte('date', monthStart),
      supabase.from('health_events').select('id, date, animal_id, event_type, status, withdrawal_end, animals(tag, name)').eq('farm_id', farm.id).order('date', { ascending: false }).limit(5),
      supabase.from('farm_tasks').select('id, title, due_date, priority, status').eq('farm_id', farm.id).order('created_at', { ascending: false }).limit(5),
      supabase.from('feed_inventory').select('name, current_stock, reorder_level, unit').eq('farm_id', farm.id),
    ]);

    const animals = animalsRes.data || [];
    const milkRecords = milkRes.data || [];
    const todayMilkRecords = todayMilkRes.data || [];
    const expenses = expensesRes.data || [];
    const sales = salesRes.data || [];
    const healthEvents = healthRes.data || [];
    const tasks = tasksRes.data || [];
    const feedItems = feedRes.data || [];

    // Today's milk: sum of all milk_records with today's date
    const todayMilkTotal = todayMilkRecords.reduce((s, r) => s + (Number(r.litres) || 0), 0);

    // 7-day aggregation
    const milkByDay: Record<string, number> = {};
    for (const day of sevenDays) milkByDay[day] = 0;
    for (const r of milkRecords) {
      const dayKey = typeof r.date === 'string' ? r.date.slice(0, 10) : dateStr(new Date(r.date));
      if (milkByDay[dayKey] !== undefined) {
        milkByDay[dayKey] += Number(r.litres) || 0;
      }
    }
    const recentMilk = sevenDays.map((date) => ({ date, litres: Math.round(milkByDay[date] * 10) / 10 }));
    const weekMilkTotal = recentMilk.reduce((s, r) => s + r.litres, 0);

    // Month-to-date milk: sum from the dedicated month query (not the 7-day one)
    const monthMilkRecords = monthMilkRes.data || [];
    const monthMilkTotal = monthMilkRecords.reduce((s, r) => s + (Number(r.litres) || 0), 0);

    const lactatingCount = animals.filter((a) => a.status === 'Lactating').length;
    // Sick animals remain eligible for milk recording in the milk-recording workflow.
    const milkRecordingAnimalCount = animals.filter((a) => a.status === 'Lactating' || a.status === 'Sick').length;
    const pregnantCount = animals.filter((a) => a.pregnant).length;
    const activeAnimals = animals.filter((a) => a.status !== 'Sold' && a.status !== 'Deceased');
    const sickCount = activeAnimals.filter((a) => a.status === 'Sick').length;
    const mtdExpenses = expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const mtdIncome = sales.reduce((s, sale) => s + (Number(sale.total) || 0), 0);

    // Per-cow today's milk from records (not the stale accumulator on animals table)
    const todayByAnimal: Record<string, number> = {};
    for (const r of todayMilkRecords) {
      if (r.animal_id) {
        todayByAnimal[r.animal_id] = (todayByAnimal[r.animal_id] || 0) + (Number(r.litres) || 0);
      }
    }
    const topProducers = animals
      .filter((a) => (todayByAnimal[a.id] || 0) > 0)
      .sort((a, b) => (todayByAnimal[b.id] || 0) - (todayByAnimal[a.id] || 0))
      .slice(0, 6)
      .map((a) => ({ tag: a.tag, name: a.name, today_milk: Math.round((todayByAnimal[a.id] || 0) * 10) / 10, avg_milk: Number(a.avg_milk) || 0 }));

    const alerts: { severity: string; title: string; detail: string }[] = [];
    if (sickCount > 0) {
      alerts.push({ severity: 'critical', title: `${sickCount} cow${sickCount > 1 ? 's' : ''} require treatment`, detail: 'Active health events need attention' });
    }
    const activeWithdrawals = healthEvents.filter((e) => e.status === 'Active' && e.withdrawal_end);
    if (activeWithdrawals.length > 0) {
      alerts.push({ severity: 'critical', title: 'Milk withdrawal active', detail: `${activeWithdrawals.length} cow${activeWithdrawals.length > 1 ? 's' : ''} — do not sell milk until cleared` });
    }
    if (pregnantCount > 0) {
      alerts.push({ severity: 'info', title: `${pregnantCount} pregnant cow${pregnantCount > 1 ? 's' : ''}`, detail: 'Monitor for upcoming calving dates' });
    }
    const lowStockFeeds = feedItems.filter((f: any) => f.reorder_level > 0 && Number(f.current_stock) <= Number(f.reorder_level));
    if (lowStockFeeds.length > 0) {
      alerts.push({
        severity: 'warning',
        title: `${lowStockFeeds.length} feed${lowStockFeeds.length > 1 ? 's' : ''} running low`,
        detail: lowStockFeeds.map((f: any) => `${f.name} (${Number(f.current_stock).toFixed(1)} ${f.unit})`).join(', '),
      });
    }

    const recentHealthMapped = healthEvents.map((e) => {
      const a = Array.isArray(e.animals) ? e.animals[0] : e.animals;
      return {
        id: e.id,
        date: e.date,
        tag: a?.tag || '—',
        name: a?.name || '',
        event_type: e.event_type,
        status: e.status,
        withdrawal_end: e.withdrawal_end,
      };
    });

    setData({
      animalCount: animals.length,
      activeAnimalCount: activeAnimals.length,
      lactatingCount,
      milkRecordingAnimalCount,
      pregnantCount,
      sickCount,
      feedInventoryCount: feedItems.filter((f: any) => Number(f.reorder_level) > 0).length,
      lowStockFeedCount: feedItems.filter((f: any) => Number(f.reorder_level) > 0 && Number(f.current_stock) <= Number(f.reorder_level)).length,
      todayMilkTotal,
      weekMilkTotal,
      monthMilkTotal,
      mtdIncome,
      mtdExpenses,
      estimatedProfit: mtdIncome - mtdExpenses,
      recentMilk,
      recentHealth: recentHealthMapped,
      recentTasks: tasks,
      topProducers,
      alerts,
    });
    setLoading(false);
  }, [farm]);

  useEffect(() => {
    if (!farm) {
      setData(null);
      setLoading(false);
      return;
    }
    fetchData();
  }, [farm, fetchData]);

  return { data, loading, refresh: fetchData };
}
