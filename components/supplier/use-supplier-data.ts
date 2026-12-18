'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import {
  fetchSupplierOrders, fetchOrderItems, fetchSupplierSettlements, fetchSupplierCatalogue,
  fetchSupplierDashboardStats, fetchSupplierAvailableBalance,
  type MarketplaceOrder, type OrderItem, type OrderStatus, type CommissionConfig,
} from '@/lib/marketplace';
import { timeout } from '@/components/driver/journey';
import { useSupplier } from '@/lib/use-supplier';
import { canCancelOrder, mergeOrders, nextSupplierStatus } from './order-workflow';

type Refund = { id: string; order_id: string; status: string; requested_amount: number; currency: string };
type Journey = { order_id: string; status: string; journey_stage: string };
type OrderData = { orders: MarketplaceOrder[]; items: OrderItem[]; refunds: Refund[]; journeys: Journey[] };

async function detailBatch(ids: string[]) {
  if (!ids.length) return { items: [], refunds: [], journeys: [] };
  const [items, refunds, journeys] = await Promise.all([
    fetchOrderItems(ids),
    supabase.from('marketplace_refund_cases').select('id,order_id,status,requested_amount,currency,created_at')
      .in('order_id', ids).order('created_at', { ascending: false }),
    supabase.from('delivery_assignments').select('order_id,status,journey_stage,created_at')
      .in('order_id', ids).order('created_at', { ascending: false }),
  ]);
  if (refunds.error) throw refunds.error;
  if (journeys.error) throw journeys.error;
  return { items, refunds: (refunds.data ?? []) as Refund[], journeys: (journeys.data ?? []) as Journey[] };
}

async function details(ids: string[]) {
  const batches = Array.from({ length: Math.ceil(ids.length / 100) }, (_, index) => ids.slice(index * 100, index * 100 + 100));
  const results = await Promise.all(batches.map(detailBatch));
  return {
    items: results.flatMap(result => result.items),
    refunds: results.flatMap(result => result.refunds),
    journeys: results.flatMap(result => result.journeys),
  };
}

export function useSupplierOrders(supplierId: string | undefined) {
  const { reportError } = useSupplier();
  const [data, setData] = useState<OrderData | null>(null);
  const [failed, setFailed] = useState(false);
  const [online, setOnline] = useState(true);
  const [acting, setActing] = useState(false);
  const inFlight = useRef(false);
  const generation = useRef(0);
  const request = useRef(0);
  const orderRequests = useRef(new Map<string, number>());
  const ready = useRef(false);
  const alive = useRef(false);

  const reload = useCallback(async () => {
    if (!supplierId) return;
    const scope = generation.current;
    const seq = ++request.current;
    try {
      const orders = await timeout(fetchSupplierOrders(supplierId));
      const more = await timeout(details(orders.map(order => order.id)));
      if (!alive.current || generation.current !== scope || request.current !== seq) return;
      setData(previous => ({ orders: previous ? mergeOrders(orders, previous.orders.filter(order => orders.some(row => row.id === order.id))) : orders, ...more }));
      ready.current = true;
      setFailed(false);
    } catch (error) {
      if (!alive.current || generation.current !== scope || request.current !== seq) return;
      reportError(error);
      setFailed(true);
    }
  }, [supplierId, reportError]);

  const refreshOrder = useCallback(async (id: string) => {
    if (!supplierId || !ready.current) { await reload(); return; }
    const scope = generation.current;
    const version = (orderRequests.current.get(id) ?? 0) + 1;
    orderRequests.current.set(id, version);
    try {
      const [row, more] = await Promise.all([
        timeout(supabase.from('marketplace_orders').select('*').eq('supplier_id', supplierId).eq('id', id).maybeSingle()),
        timeout(details([id])),
      ]);
      if (row.error) throw row.error;
      if (!alive.current || scope !== generation.current || orderRequests.current.get(id) !== version) return;
      setData(previous => {
        if (!previous) return previous;
        // Never regress an order due to an older realtime response.
        const order = row.data as MarketplaceOrder | null;
        const current = previous.orders.find(value => value.id === id);
        if (order && current && Date.parse(order.updated_at) < Date.parse(current.updated_at)) return previous;
        return {
          orders: order ? mergeOrders(previous.orders, [order]) : previous.orders.filter(value => value.id !== id),
          items: [...previous.items.filter(value => value.order_id !== id), ...more.items],
          refunds: [...previous.refunds.filter(value => value.order_id !== id), ...more.refunds],
          journeys: [...previous.journeys.filter(value => value.order_id !== id), ...more.journeys],
        };
      });
    } catch (error) {
      if (alive.current && scope === generation.current && orderRequests.current.get(id) === version) {
        reportError(error);
        setFailed(true);
      }
    }
  }, [supplierId, reportError, reload]);

  // Keep the channel stable even when a request fails.
  const refreshRef = useRef(refreshOrder);
  useEffect(() => { refreshRef.current = refreshOrder; }, [refreshOrder]);

  useEffect(() => {
    if (!supplierId) return;
    alive.current = true;
    generation.current++;
    ready.current = false;
    orderRequests.current.clear();
    setData(null);
    setFailed(false);
    let connected = false;
    let stopped = false;
    const updateOnline = () => {
      setOnline(navigator.onLine);
      if (navigator.onLine) void reload();
    };
    setOnline(navigator.onLine);
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
    const changed = (id: unknown) => {
      if (!stopped && typeof id === 'string') void refreshRef.current(id);
    };
    const channel = supabase.channel(`supplier-portal:${supplierId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'marketplace_orders', filter: `supplier_id=eq.${supplierId}` },
        payload => changed((payload.new as { id?: string }).id ?? (payload.old as { id?: string }).id))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'delivery_assignments', filter: `supplier_id=eq.${supplierId}` },
        payload => changed((payload.new as { order_id?: string }).order_id ?? (payload.old as { order_id?: string }).order_id))
      .subscribe(status => {
        if (stopped) return;
        connected = status === 'SUBSCRIBED';
        if (connected) void reload();
      });
    void reload();
    const timer = window.setInterval(() => {
      if (!connected && navigator.onLine) void reload();
    }, 15000);
    return () => {
      stopped = true;
      alive.current = false;
      generation.current++;
      window.clearInterval(timer);
      window.removeEventListener('online', updateOnline);
      window.removeEventListener('offline', updateOnline);
      void supabase.removeChannel(channel);
    };
  }, [supplierId, reload]);

  const transition = async (order: MarketplaceOrder, next: OrderStatus, reason?: string) => {
    if (inFlight.current || !navigator.onLine || failed) return false;
    if (next !== nextSupplierStatus(order.status) && !(next === 'CANCELLED' && canCancelOrder(order.status))) return false;
    inFlight.current = true;
    setActing(true);
    try {
      const { data: result, error } = await timeout(supabase.rpc('transition_order_status', {
        p_order_id: order.id, p_new_status: next, p_reason: reason ?? null,
      }));
      if (error) throw error;
      if (result) setData(previous => previous ? {
        ...previous, orders: mergeOrders(previous.orders, [result as MarketplaceOrder]),
      } : previous);
      await refreshOrder(order.id);
      return true;
    } catch (error) {
      reportError(error);
      return false;
    } finally {
      inFlight.current = false;
      setActing(false);
    }
  };

  return { data, failed, online, acting, reload, refreshOrder, transition };
}

export const SupplierOrdersContext = createContext<ReturnType<typeof useSupplierOrders> | null>(null);
export function useOrderData() {
  const context = useContext(SupplierOrdersContext);
  if (!context) throw new Error('Supplier order data provider is missing');
  return context;
}

export function useSection<T>(load: () => Promise<T>, reportError: (error: unknown) => boolean) {
  const [data, setData] = useState<T | undefined>();
  const [failed, setFailed] = useState(false);
  const request = useRef(0);
  const reload = useCallback(async () => {
    const version = ++request.current;
    try {
      const result = await timeout(load());
      if (version === request.current) { setData(result); setFailed(false); }
    } catch (error) {
      if (version === request.current) { reportError(error); setFailed(true); }
    }
  }, [load, reportError]);
  useEffect(() => {
    void reload();
    return () => { request.current++; };
  }, [reload]);
  return { data, failed, reload };
}

async function fetchCommissionConfigs() {
  const { data, error } = await supabase.from('marketplace_commission_configs').select('*').is('supplier_id', null);
  if (error) throw error;
  return (data ?? []) as CommissionConfig[];
}

export function useSupplierData(supplierId: string) {
  const { reportError } = useSupplier();
  const settlements = useSection(useCallback(() => fetchSupplierSettlements(supplierId), [supplierId]), reportError);
  const catalogue = useSection(fetchSupplierCatalogue, reportError);
  const stats = useSection(fetchSupplierDashboardStats, reportError);
  const balance = useSection(fetchSupplierAvailableBalance, reportError);
  const commission = useSection(fetchCommissionConfigs, reportError);
  return { settlements, catalogue, stats, balance, commission };
}
