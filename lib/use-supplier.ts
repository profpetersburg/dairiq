'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { fetchMySupplier, type Supplier } from '@/lib/marketplace';
import { sessionExpired, timeout } from '@/components/driver/journey';

export type SupplierState = 'loading' | 'ready' | 'none' | 'failed' | 'expired';

export function useSupplierRecord() {
  const [supplier, setRecord] = useState<Supplier | null>(null);
  const [state, setState] = useState<SupplierState>('loading');
  const generation = useRef(0);
  const expired = useRef(false);

  const reportError = useCallback((error: unknown) => {
    if (sessionExpired(error)) {
      expired.current = true;
      generation.current++;
      setRecord(null);
      setState('expired');
      return true;
    }
    return false;
  }, []);

  const setSupplier = useCallback((record: Supplier | null) => {
    if (expired.current) return;
    setRecord(record);
    setState(record ? 'ready' : 'none');
  }, []);

  const reload = useCallback(async () => {
    if (expired.current) return;
    const request = ++generation.current;
    try {
      const record = await timeout(fetchMySupplier());
      if (request === generation.current) setSupplier(record);
    } catch (error) {
      if (request !== generation.current || reportError(error)) return;
      // Keep a previously confirmed profile on transient network failure.
      setState('failed');
    }
  }, [reportError, setSupplier]);

  useEffect(() => {
    void reload();
    return () => { generation.current++; };
  }, [reload]);

  return {
    supplier, state, reload, setSupplier, reportError,
    loading: state === 'loading', failed: state === 'failed',
  };
}

export const SupplierContext = createContext<ReturnType<typeof useSupplierRecord> | null>(null);

export function useSupplier() {
  const context = useContext(SupplierContext);
  if (!context) throw new Error('Supplier portal requires its layout provider');
  return context;
}
