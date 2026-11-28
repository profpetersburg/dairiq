'use client';

import { ReactNode } from 'react';
import { AuthProvider } from '@/lib/auth-context';
import { FarmProvider } from '@/lib/farm-context';
import { OfflineProvider } from '@/lib/offline/offline-context';
import { PreferencesProvider } from '@/lib/preferences-context';
import { BasketProvider } from '@/lib/marketplace-basket';
import { CookieConsentProvider } from '@/lib/cookie-consent';

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <CookieConsentProvider>
      <AuthProvider>
        <FarmProvider>
          <OfflineProvider>
            <PreferencesProvider>
              <BasketProvider>{children}</BasketProvider>
            </PreferencesProvider>
          </OfflineProvider>
        </FarmProvider>
      </AuthProvider>
    </CookieConsentProvider>
  );
}

export function AuthProviders({ children }: { children: ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>;
}
