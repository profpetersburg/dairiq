'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  ReactNode,
} from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import { translate, type Language } from '@/lib/i18n/dictionary';

const STORAGE_KEY = 'dairiq_language';
const THEME_STORAGE_KEY = 'dairiq_theme';
export type AppTheme = 'green' | 'light';

function readStoredTheme(): AppTheme {
  if (typeof window === 'undefined') return 'green';
  return window.localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'green';
}

type PreferencesContextType = {
  language: Language;
  theme: AppTheme;
  setTheme: (theme: AppTheme) => void;
  setLanguage: (language: Language) => Promise<void>;
  t: (key: string, params?: Record<string, string | number> | string, fallback?: string) => string;
  preferencesLoaded: boolean;
  tourCompleted: boolean;
  tourOpen: boolean;
  startTour: () => void;
  closeTour: () => void;
  completeTour: () => Promise<void>;
};

const PreferencesContext = createContext<PreferencesContextType>({
  language: 'en',
  theme: 'green',
  setTheme: () => {},
  setLanguage: async () => {},
  t: (key, params, fallback) => translate('en', key, params, fallback),
  preferencesLoaded: false,
  tourCompleted: true,
  tourOpen: false,
  startTour: () => {},
  closeTour: () => {},
  completeTour: async () => {},
});

function readStoredLanguage(): Language {
  if (typeof window === 'undefined') return 'en';
  const stored = window.localStorage.getItem(STORAGE_KEY);
  return stored === 'sw' ? 'sw' : 'en';
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [language, setLanguageState] = useState<Language>(readStoredLanguage);
  const [theme, setThemeState] = useState<AppTheme>(readStoredTheme);
  const [tourCompleted, setTourCompleted] = useState(true);
  const [tourOpen, setTourOpen] = useState(false);
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);

  // Load saved preferences once the user is known
  useEffect(() => {
    if (!user) {
      setPreferencesLoaded(false);
      return;
    }

    let cancelled = false;

    (async () => {
      try {
        const { data, error } = await supabase
          .from('user_preferences')
          .select('language, tour_completed')
          .eq('user_id', user.id)
          .maybeSingle();

        if (cancelled) return;

        if (error) {
          // Fall back to local defaults rather than blocking the dashboard
          setTourCompleted(false);
          setPreferencesLoaded(true);
          return;
        }

        if (data) {
          const stored = data.language === 'sw' ? 'sw' : 'en';
          setLanguageState(stored);
          if (typeof window !== 'undefined') {
            window.localStorage.setItem(STORAGE_KEY, stored);
          }
          setTourCompleted(Boolean(data.tour_completed));
        } else {
          // First visit: show the tour, language stays at the local default
          setTourCompleted(false);
        }
        setPreferencesLoaded(true);
      } catch {
        if (cancelled) return;
        setTourCompleted(false);
        setPreferencesLoaded(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user]);

  // Apply the selected visual theme without a page reload.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme === 'green' ? 'dark' : 'light';
  }, [theme]);

  const setTheme = useCallback((next: AppTheme) => {
    setThemeState(next);
    if (typeof window !== 'undefined') window.localStorage.setItem(THEME_STORAGE_KEY, next);
  }, []);

  // Keep the document language attribute in sync for accessibility
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language;
    }
  }, [language]);

  const persist = useCallback(
    async (patch: Record<string, unknown>) => {
      if (!user) return;
      const { error } = await supabase
        .from('user_preferences')
        .upsert({ user_id: user.id, ...patch, updated_at: new Date().toISOString() }, {
          onConflict: 'user_id',
        });
      if (error) throw error;
    },
    [user]
  );

  const setLanguage = useCallback(
    async (next: Language) => {
      setLanguageState(next);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(STORAGE_KEY, next);
      }
      await persist({ language: next });
    },
    [persist]
  );

  const completeTour = useCallback(async () => {
    setTourOpen(false);
    setTourCompleted(true);
    try {
      await persist({ tour_completed: true, tour_completed_at: new Date().toISOString() });
    } catch {
      // The tour is dismissed for this session regardless of the write result
    }
  }, [persist]);

  const startTour = useCallback(() => setTourOpen(true), []);
  const closeTour = useCallback(() => setTourOpen(false), []);

  // Show the tour automatically the first time a user lands in the dashboard
  useEffect(() => {
    if (!user || !preferencesLoaded || tourCompleted) return;
    const timer = setTimeout(() => setTourOpen(true), 700);
    return () => clearTimeout(timer);
  }, [user, preferencesLoaded, tourCompleted]);

  const t = useCallback(
    (key: string, params?: Record<string, string | number> | string, fallback?: string) =>
      translate(language, key, params, fallback),
    [language]
  );

  const value = useMemo(
    () => ({
      language,
      setLanguage,
      theme,
      setTheme,
      t,
      preferencesLoaded,
      tourCompleted,
      tourOpen,
      startTour,
      closeTour,
      completeTour,
    }),
    [language, setLanguage, theme, setTheme, t, preferencesLoaded, tourCompleted, tourOpen, startTour, closeTour, completeTour]
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences() {
  return useContext(PreferencesContext);
}
