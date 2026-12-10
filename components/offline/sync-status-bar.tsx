'use client';

import { useEffect, useState } from 'react';
import { useOffline } from '@/lib/offline/offline-context';
import { Wifi, WifiOff, RefreshCw, Check, AlertTriangle, CloudUpload } from 'lucide-react';
import { cn } from '@/lib/utils';

export function SyncStatusBar() {
  const { isOnline, syncStatus, pendingCount, lastSyncError, syncNow } = useOffline();
  const [dismissed, setDismissed] = useState(false);

  // Reset dismissal when status changes
  useEffect(() => {
    setDismissed(false);
  }, [syncStatus, isOnline]);

  if (dismissed) return null;

  // Don't show anything when online and idle with no pending items
  if (isOnline && syncStatus === 'idle' && pendingCount === 0) return null;

  let config = {
    icon: Wifi,
    message: 'Online',
    bgColor: 'bg-success/10',
    textColor: 'text-success',
    borderColor: 'border-success/20',
    showSyncButton: false,
  };

  if (!isOnline) {
    config = {
      icon: WifiOff,
      message: pendingCount > 0
        ? `Offline — ${pendingCount} change${pendingCount > 1 ? 's' : ''} waiting to sync`
        : "Offline — changes will sync when you're connected",
      bgColor: 'bg-warning/10',
      textColor: 'text-warning',
      borderColor: 'border-warning/20',
      showSyncButton: false,
    };
  } else if (syncStatus === 'syncing') {
    config = {
      icon: RefreshCw,
      message: 'Syncing...',
      bgColor: 'bg-primary/10',
      textColor: 'text-primary',
      borderColor: 'border-primary/20',
      showSyncButton: false,
    };
  } else if (syncStatus === 'pending') {
    config = {
      icon: CloudUpload,
      message: `${pendingCount} change${pendingCount > 1 ? 's' : ''} waiting to sync`,
      bgColor: 'bg-warning/10',
      textColor: 'text-warning',
      borderColor: 'border-warning/20',
      showSyncButton: true,
    };
  } else if (syncStatus === 'synced') {
    config = {
      icon: Check,
      message: 'All changes synced',
      bgColor: 'bg-success/10',
      textColor: 'text-success',
      borderColor: 'border-success/20',
      showSyncButton: false,
    };
  } else if (syncStatus === 'failed') {
    config = {
      icon: AlertTriangle,
      message: lastSyncError || 'Sync failed — we\'ll retry automatically',
      bgColor: 'bg-destructive/10',
      textColor: 'text-destructive',
      borderColor: 'border-destructive/20',
      showSyncButton: true,
    };
  }

  const Icon = config.icon;

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
      'fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom))] left-0 right-0 z-40 flex items-center justify-between gap-3 border-t px-3 py-2 text-sm transition-all sm:px-4 lg:bottom-0',
      config.bgColor, config.borderColor, config.textColor,
    )}>
      <div className="flex items-center gap-2 min-w-0">
        <Icon className={cn('h-4 w-4 shrink-0', syncStatus === 'syncing' && 'animate-spin')} />
        <span className="truncate">{config.message}</span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {config.showSyncButton && (
          <button
            onClick={syncNow}
            disabled={!isOnline || syncStatus === 'syncing'}
            className={cn(
              'inline-flex min-h-10 items-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-50',
              'bg-current/10 hover:bg-current/20',
            )}
          >
            <RefreshCw className="h-3 w-3" />
            Sync now
          </button>
        )}
        <button
          onClick={() => setDismissed(true)}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-base opacity-60 transition-opacity hover:bg-current/10 hover:opacity-100"
          aria-label="Dismiss"
        >
          ×
        </button>
      </div>
    </div>
  );
}
