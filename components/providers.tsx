'use client';

import { ReactNode } from 'react';
import { AuthProvider } from '@/lib/auth-context';
import { FarmProvider } from '@/lib/farm-context';
import { OfflineProvider } from '@/lib/offline/offline-context';

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <FarmProvider>
        <OfflineProvider>{children}</OfflineProvider>
      </FarmProvider>
    </AuthProvider>
  );
}

export function AuthProviders({ children }: { children: ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>;
}
