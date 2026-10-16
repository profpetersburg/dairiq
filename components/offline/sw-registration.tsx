'use client';

import { useEffect } from 'react';
import { toast } from 'sonner';

export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!('serviceWorker' in navigator)) return;

    const register = async () => {
      try {
        const registration = await navigator.serviceWorker.register('/sw.js', {
          scope: '/',
        });

        // Check for updates periodically (every 60 minutes)
        setInterval(() => {
          registration.update().catch(() => {});
        }, 60 * 60 * 1000);

        // When a new SW is found, tell it to activate immediately
        registration.addEventListener('updatefound', () => {
          const newWorker = registration.installing;
          if (newWorker) {
            newWorker.addEventListener('statechange', () => {
              if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                newWorker.postMessage('SKIP_WAITING');
              }
            });
          }
        });
      } catch (err) {
        console.warn('Service worker registration failed:', err);
      }
    };

    // When the new SW takes over, prompt the user to refresh
    const onControllerChange = () => {
      toast.info('A new version of DairiQ is available. Refresh to update.', {
        duration: 10000,
        action: {
          label: 'Refresh',
          onClick: () => window.location.reload(),
        },
      });
    };

    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

    // Also listen for the SW_UPDATED message directly
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data === 'SW_UPDATED') {
        toast.info('A new version of DairiQ is available. Refresh to update.', {
          duration: 10000,
          action: {
            label: 'Refresh',
            onClick: () => window.location.reload(),
          },
        });
      }
    });

    register();

    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
    };
  }, []);

  return null;
}
