'use client';

import { useCallback, useEffect, useState } from 'react';
import { fetchMySupplier, type Supplier } from '@/lib/marketplace';

/**
 * Loads the signed-in user's supplier record. Returns `supplier: null` when the user has
 * not started an application, which the portal treats as "show the onboarding entry
 * point" rather than an error.
 */
export function useSupplier() {
  const [supplier, setSupplier] = useState<Supplier | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      setSupplier(await fetchMySupplier());
    } catch {
      setFailed(true);
      setSupplier(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  return { supplier, loading, failed, reload, setSupplier };
}
