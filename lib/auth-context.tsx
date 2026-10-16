'use client';

import { createContext, useContext, useEffect, useState, useRef, useCallback, ReactNode } from 'react';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { warmUpCache, clearLocalCache } from '@/lib/offline/data-access';

type AuthContextType = {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signOut: () => Promise<void>;
  twoFactorRequired: boolean;
  twoFactorVerified: boolean;
  twoFactorChecked: boolean;
  refreshTwoFactorStatus: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType>({
  user: null,
  session: null,
  loading: true,
  signOut: async () => {},
  twoFactorRequired: false,
  twoFactorVerified: false,
  twoFactorChecked: false,
  refreshTwoFactorStatus: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [twoFactorRequired, setTwoFactorRequired] = useState(false);
  const [twoFactorVerified, setTwoFactorVerified] = useState(false);
  const [twoFactorChecked, setTwoFactorChecked] = useState(false);

  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoLogoutMinutesRef = useRef<number>(0);


  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    await clearLocalCache();
    setTwoFactorRequired(false);
    setTwoFactorVerified(false);
    setTwoFactorChecked(false);
  }, []);

  const checkTwoFactorStatus = useCallback(async (currentSession: Session | null) => {
    if (!currentSession) {
      setTwoFactorRequired(false);
      setTwoFactorVerified(false);
      setTwoFactorChecked(true);
      return;
    }

    try {
      const token = currentSession.access_token;
      let sessionId = 'unknown';
      try {
        const payload = JSON.parse(atob(token.split('.')[1]));
        sessionId = payload.jti || payload.session_id || payload.sub || 'unknown';
      } catch {}

      const { data: verified } = await supabase.rpc('is_2fa_verified', {
        p_session_id: sessionId,
      });

      if (verified) {
        setTwoFactorRequired(false);
        setTwoFactorVerified(true);
        setTwoFactorChecked(true);
        return;
      }

      const { data: settings } = await supabase
        .from('user_2fa_settings')
        .select('two_factor_enabled')
        .eq('user_id', currentSession.user.id)
        .maybeSingle();

      const { data: roleRequired } = await supabase.rpc('is_user_2fa_required', {
        p_user_id: currentSession.user.id,
      });

      if (settings?.two_factor_enabled || roleRequired) {
        setTwoFactorRequired(true);
        setTwoFactorVerified(false);
      } else {
        setTwoFactorRequired(false);
        setTwoFactorVerified(false);
      }
      setTwoFactorChecked(true);
    } catch {
      setTwoFactorRequired(false);
      setTwoFactorVerified(false);
      setTwoFactorChecked(true);
    }
  }, []);

  const refreshTwoFactorStatus = useCallback(async () => {
    await checkTwoFactorStatus(session);
  }, [checkTwoFactorStatus, session]);

  // Fetch auto-logout setting from site_settings
  const fetchAutoLogoutMinutes = useCallback(async () => {
    try {
      const { data } = await supabase
        .from('site_settings')
        .select('auto_logout_minutes')
        .eq('id', 1)
        .maybeSingle();
      autoLogoutMinutesRef.current = data?.auto_logout_minutes || 0;
    } catch {}
  }, []);

  // Reset the idle timer
  const resetIdleTimer = useCallback(() => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    const minutes = autoLogoutMinutesRef.current;
    if (minutes > 0 && user) {
      idleTimerRef.current = setTimeout(() => {
        signOut();
      }, minutes * 60 * 1000);
    }
  }, [user, signOut]);

  // Set up auth state listener
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      setLoading(false);
      checkTwoFactorStatus(session);
      if (session) fetchAutoLogoutMinutes();
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
      setUser(newSession?.user ?? null);
      setLoading(false);
      checkTwoFactorStatus(newSession);
      if (newSession) fetchAutoLogoutMinutes();
    });

    return () => subscription.unsubscribe();
  }, [checkTwoFactorStatus, fetchAutoLogoutMinutes]);

  // Set up idle activity listeners and timer
  useEffect(() => {
    if (!user || autoLogoutMinutesRef.current === 0) return;

    const activityEvents = ['mousedown', 'keydown', 'touchstart', 'scroll'];

    const handleActivity = () => {
      resetIdleTimer();
    };

    activityEvents.forEach((evt) => {
      window.addEventListener(evt, handleActivity, { passive: true });
    });

    resetIdleTimer();

    return () => {
      activityEvents.forEach((evt) => {
        window.removeEventListener(evt, handleActivity);
      });
      if (idleTimerRef.current) {
        clearTimeout(idleTimerRef.current);
      }
    };
  }, [user, resetIdleTimer]);

  // Re-check auto-logout setting periodically (in case admin changes it)
  useEffect(() => {
    if (!user) return;
    const interval = setInterval(fetchAutoLogoutMinutes, 60000);
    return () => clearInterval(interval);
  }, [user, fetchAutoLogoutMinutes]);

  return (
    <AuthContext.Provider value={{ user, session, loading, signOut, twoFactorRequired, twoFactorVerified, twoFactorChecked, refreshTwoFactorStatus }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
