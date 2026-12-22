'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { parseAccountWorkspace, type AccountWorkspace } from '@/lib/account-workspace';

// A route hint is never authorization. Resolve the authenticated identity in
// the database, rather than trusting an email typed into the sign-in form.
export function useAccountWorkspace(userId: string | undefined, email: string | undefined) {
  const key = userId ? userId + ':' + (email ?? '') : null;
  const [result, setResult] = useState<{ key: string; workspace: AccountWorkspace | 'error' } | null>(null);
  useEffect(() => {
    if (!key) { setResult(null); return; }
    let live = true;
    let revision = 0;
    const check = async () => {
      const version = ++revision;
      try {
        const { data, error } = await supabase.rpc('get_my_account_workspace');
        const workspace = error ? null : parseAccountWorkspace(data);
        if (live && version === revision) setResult({ key, workspace: workspace ?? 'error' });
      } catch {
        if (live && version === revision) setResult({ key, workspace: 'error' });
      }
    };
    void check();
    const refresh = () => { if (!document.hidden) void check(); };
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    return () => { live = false; window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [key]);
  return !key ? 'signed_out' : result?.key === key ? result.workspace : 'loading';
}
