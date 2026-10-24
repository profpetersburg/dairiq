'use client';

import { createContext, useContext, useEffect, useState, useCallback, useRef, ReactNode } from 'react';
import { getPendingQueueCount, processSyncQueue, isCurrentlySyncing } from './sync-engine';

export type ConnectionStatus = 'online' | 'offline';
export type SyncStatus = 'idle' | 'syncing' | 'pending' | 'synced' | 'failed';

type OfflineContextType = {
  isOnline: boolean;
  syncStatus: SyncStatus;
  pendingCount: number;
  lastSyncError: string | null;
  syncNow: () => Promise<void>;
  refreshPendingCount: () => Promise<void>;
};

const OfflineContext = createContext<OfflineContextType>({
  isOnline: true,
  syncStatus: 'idle',
  pendingCount: 0,
  lastSyncError: null,
  syncNow: async () => {},
  refreshPendingCount: async () => {},
});

const POLL_INTERVAL_MS = 30000;

export function OfflineProvider({ children }: { children: ReactNode }) {
  const [isOnline, setIsOnline] = useState(true);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [pendingCount, setPendingCount] = useState(0);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);

  const syncStatusRef = useRef<SyncStatus>('idle');
  syncStatusRef.current = syncStatus;

  const refreshPendingCount = useCallback(async () => {
    try {
      const count = await getPendingQueueCount();
      setPendingCount(count);
      const status = syncStatusRef.current;
      if (count > 0 && status === 'idle') {
        setSyncStatus('pending');
      } else if (count === 0 && status === 'pending') {
        setSyncStatus('idle');
      }
    } catch {}
  }, []);

  const syncNow = useCallback(async () => {
    if (!navigator.onLine || isCurrentlySyncing()) return;
    setSyncStatus('syncing');
    setLastSyncError(null);
    try {
      const result = await processSyncQueue();
      if (result.failed > 0) {
        setSyncStatus('failed');
        setLastSyncError(`${result.failed} change(s) failed to sync`);
      } else {
        setSyncStatus('synced');
        setTimeout(() => {
          setSyncStatus((prev) => (prev === 'synced' ? 'idle' : prev));
        }, 3000);
      }
      await refreshPendingCount();
    } catch (err: any) {
      setSyncStatus('failed');
      setLastSyncError(String(err?.message || err));
    }
  }, [refreshPendingCount]);

  // Online/offline detection and pending-count polling
  useEffect(() => {
    const updateOnlineStatus = () => {
      const online = navigator.onLine;
      setIsOnline(online);
      if (online) {
        setTimeout(() => syncNow(), 1000);
      } else {
        setSyncStatus('pending');
      }
    };

    setIsOnline(navigator.onLine);
    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);

    refreshPendingCount();

    // Re-check less often while the tab is hidden or the device is online with nothing queued
    const interval = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      if (navigator.onLine && syncStatusRef.current === 'idle') return;
      refreshPendingCount();
    }, POLL_INTERVAL_MS);

    return () => {
      window.removeEventListener('online', updateOnlineStatus);
      window.removeEventListener('offline', updateOnlineStatus);
      clearInterval(interval);
    };
  }, [syncNow, refreshPendingCount]);

  // Auto-sync when pending items exist and online
  useEffect(() => {
    if (isOnline && pendingCount > 0 && syncStatus !== 'syncing' && syncStatus !== 'failed') {
      const timer = setTimeout(() => syncNow(), 2000);
      return () => clearTimeout(timer);
    }
  }, [isOnline, pendingCount, syncStatus, syncNow]);

  return (
    <OfflineContext.Provider value={{
      isOnline,
      syncStatus,
      pendingCount,
      lastSyncError,
      syncNow,
      refreshPendingCount,
    }}>
      {children}
    </OfflineContext.Provider>
  );
}

export function useOffline() {
  return useContext(OfflineContext);
}
