'use client';

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  ReactNode,
} from 'react';

type CookieCategory = 'essential' | 'functional' | 'analytics' | 'marketing';

type ConsentState = {
  essential: boolean;
  functional: boolean;
  analytics: boolean;
  marketing: boolean;
};

type ConsentRecord = ConsentState & {
  timestamp: string;
  version: string;
};

const POLICY_VERSION = '2026-11-28-v1';
const CONSENT_KEY = 'dairiq_cookie_consent';
const RENEWAL_DAYS = 180;

const DEFAULT_STATE: ConsentState = {
  essential: true,
  functional: false,
  analytics: false,
  marketing: false,
};

type CookieConsentContextType = {
  consent: ConsentState | null;
  hasResponded: boolean;
  bannerVisible: boolean;
  settingsOpen: boolean;
  showBanner: () => void;
  hideBanner: () => void;
  openSettings: () => void;
  closeSettings: () => void;
  acceptAll: () => void;
  rejectOptional: () => void;
  savePreferences: (prefs: ConsentState) => void;
};

const CookieConsentContext = createContext<CookieConsentContextType | null>(null);

export function useCookieConsent() {
  const ctx = useContext(CookieConsentContext);
  if (!ctx) throw new Error('useCookieConsent must be used within CookieConsentProvider');
  return ctx;
}

function readStoredConsent(): ConsentRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ConsentRecord;
    if (parsed.version !== POLICY_VERSION) return null;
    const ageMs = Date.now() - new Date(parsed.timestamp).getTime();
    if (ageMs > RENEWAL_DAYS * 86400000) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeStoredConsent(state: ConsentState) {
  if (typeof window === 'undefined') return;
  const record: ConsentRecord = {
    ...state,
    timestamp: new Date().toISOString(),
    version: POLICY_VERSION,
  };
  try {
    localStorage.setItem(CONSENT_KEY, JSON.stringify(record));
  } catch {
    /* storage may be unavailable in private mode */
  }
}

export function CookieConsentProvider({ children }: { children: ReactNode }) {
  const [consent, setConsent] = useState<ConsentState | null>(null);
  const [hasResponded, setHasResponded] = useState(false);
  const [bannerVisible, setBannerVisible] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    const stored = readStoredConsent();
    if (stored) {
      const { timestamp, version, ...state } = stored;
      setConsent(state);
      setHasResponded(true);
    } else {
      setBannerVisible(true);
    }
  }, []);

  const acceptAll = useCallback(() => {
    const all: ConsentState = {
      essential: true,
      functional: true,
      analytics: true,
      marketing: true,
    };
    writeStoredConsent(all);
    setConsent(all);
    setHasResponded(true);
    setBannerVisible(false);
    setSettingsOpen(false);
  }, []);

  const rejectOptional = useCallback(() => {
    const onlyEssential: ConsentState = { ...DEFAULT_STATE };
    writeStoredConsent(onlyEssential);
    setConsent(onlyEssential);
    setHasResponded(true);
    setBannerVisible(false);
    setSettingsOpen(false);
  }, []);

  const savePreferences = useCallback((prefs: ConsentState) => {
    const state: ConsentState = { ...prefs, essential: true };
    writeStoredConsent(state);
    setConsent(state);
    setHasResponded(true);
    setBannerVisible(false);
    setSettingsOpen(false);
  }, []);

  const showBanner = useCallback(() => setBannerVisible(true), []);
  const hideBanner = useCallback(() => setBannerVisible(false), []);
  const openSettings = useCallback(() => {
    setBannerVisible(false);
    setSettingsOpen(true);
  }, []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);

  return (
    <CookieConsentContext.Provider
      value={{
        consent,
        hasResponded,
        bannerVisible,
        settingsOpen,
        showBanner,
        hideBanner,
        openSettings,
        closeSettings,
        acceptAll,
        rejectOptional,
        savePreferences,
      }}
    >
      {children}
    </CookieConsentContext.Provider>
  );
}
