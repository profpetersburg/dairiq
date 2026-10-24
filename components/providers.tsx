'use client';

import { ReactNode } from 'react';
import { AuthProvider } from '@/lib/auth-context';
import { FarmProvider } from '@/lib/farm-context';
import { OfflineProvider } from '@/lib/offline/offline-context';
import { PreferencesProvider } from '@/lib/preferences-context';

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <FarmProvider>
        <OfflineProvider>
          <PreferencesProvider>{children}</PreferencesProvider>
        </OfflineProvider>
      </FarmProvider>
    </AuthProvider>
  );
}

export function AuthProviders({ children }: { children: ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>;
}
