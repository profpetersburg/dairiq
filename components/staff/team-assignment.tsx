'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type Manager = { id: string; name: string; staffCode: string; workspaceRole: string; territory: string | null; status?: string };
type Options = { currentManager: Manager | null; territory: string | null; total: number; managers: Manager[] };
const PAGE_SIZE = 25;
const managerRole = (role: string) => role === 'regional_manager' ? 'Regional manager' : 'Sales manager';

export function StaffTeamAssignment({ staffId, staffName, onSaved, onCancel }: {
  staffId: string; staffName: string; onSaved: () => Promise<void>; onCancel: () => void;
}) {
  const [options, setOptions] = useState<Options | null>(null);
  const [baseline, setBaseline] = useState<{ managerId: string | null; territory: string | null } | null>(null);
  const [selected, setSelected] = useState<Manager | null>(null);
  const [territory, setTerritory] = useState('');
  const [reason, setReason] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [revision, setRevision] = useState(0);
  const savingRef = useRef(false);
  const initialized = useRef(false);
  const mounted = useRef(true);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    let live = true;
    setLoading(true);
    setOptions(null);
    setMessage('');
    void (async () => {
      try {
        const result = await supabase.rpc('staff_admin_team_options', { p_staff_id: staffId, p_search: search, p_limit: PAGE_SIZE, p_offset: offset });
        if (!live) return;
        if (result.error || !result.data || !Array.isArray(result.data.managers)) throw new Error('Could not load managers');
        const data = result.data as Options;
        setOptions(data);
        if (!initialized.current) {
          initialized.current = true;
          setBaseline({ managerId: data.currentManager?.id ?? null, territory: data.territory ?? null });
          setSelected(data.currentManager ?? null);
          setTerritory(data.territory ?? '');
        }
      } catch {
        if (live) setMessage('Could not load reporting lines. Retry or sign in again.');
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => { live = false; };
  }, [staffId, search, offset, revision]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (savingRef.current || !baseline || !options || reason.trim().length < 3) return;
    savingRef.current = true;
    setSaving(true);
    setMessage('');
    try {
      const result = await supabase.rpc('staff_admin_assign_manager', {
        p_staff_id: staffId, p_manager_id: selected?.id ?? null, p_expected_manager_id: baseline.managerId,
        p_territory: territory.trim() || null, p_expected_territory: baseline.territory, p_reason: reason.trim(),
      });
      if (!mounted.current) return;
      if (result.error) {
        if (result.error.code === '40001') {
          initialized.current = false;
          setBaseline(null);
          setRevision(n => n + 1);
          setMessage('Another administrator changed this reporting line. Review the updated values before saving again.');
        } else {
          setMessage('Could not save this reporting line. Select an active manager with an appropriate role and try again.');
        }
        return;
      }
      await onSaved();
    } catch {
      if (mounted.current) setMessage('Could not save changes. Refresh the directory before retrying.');
    } finally {
      savingRef.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  return <section className="mt-3 space-y-3 rounded-xl border p-3" aria-label={'Reporting line for ' + staffName}>
    <div className="space-y-1">
      <h3 className="font-semibold">Reporting line & territory</h3>
      <p className="text-xs text-muted-foreground">Assignment controls who can read this staff member’s sales results. It never changes referrals, commissions or payouts.</p>
      {baseline && <p className="text-xs">Existing manager: {options?.currentManager?.name || (baseline.managerId ? 'Current assignment' : 'Unassigned')}</p>}
    </div>
    <form className="space-y-2" onSubmit={event => { event.preventDefault(); if (!saving) { setOffset(0); setSearch(searchInput.trim()); setRevision(n => n + 1); } }}>
      <Label htmlFor={'manager-search-' + staffId}>Find an active manager</Label>
      <div className="flex items-center gap-2">
        <Input id={'manager-search-' + staffId} value={searchInput} onChange={event => setSearchInput(event.target.value)} maxLength={150} placeholder="Name, staff code or territory" disabled={saving} />
        <Button size="sm" variant="outline" disabled={saving || loading}>Search</Button>
      </div>
    </form>
    {loading && <p role="status" className="text-sm text-muted-foreground">Loading eligible managers…</p>}
    {options && <>
      <div className="space-y-2">
        <Button type="button" size="sm" variant={selected === null ? 'default' : 'outline'} onClick={() => setSelected(null)} disabled={saving}>Unassigned</Button>
        {options.managers.map(manager => <button type="button" key={manager.id} aria-pressed={selected?.id === manager.id}
          className={'w-full rounded-lg border p-2 text-left text-sm ' + (selected?.id === manager.id ? 'border-primary bg-primary/10' : '')}
          onClick={() => setSelected(manager)} disabled={saving}>
          <span className="block font-semibold">{manager.name}</span>
          <span className="block text-xs text-muted-foreground">{managerRole(manager.workspaceRole)} · {manager.staffCode} · {manager.territory || 'No territory'}</span>
        </button>)}
        {options.managers.length === 0 && <p className="text-xs text-muted-foreground">No eligible active managers found. You can leave this reporting line unassigned.</p>}
      </div>
      <div className="flex items-center gap-2">
        <Button type="button" size="sm" variant="outline" disabled={loading || saving || offset===0} onClick={() => setOffset(n => Math.max(0,n-PAGE_SIZE))}>Previous</Button>
        <Button type="button" size="sm" variant="outline" disabled={loading || saving || offset+PAGE_SIZE>=options.total} onClick={() => setOffset(n => n+PAGE_SIZE)}>Next</Button>
      </div>
    </>}
    <form onSubmit={event => void save(event)} className="space-y-3">
      <p className="text-sm font-medium">Selected manager: {selected?.name || 'Unassigned'}{selected?.status && selected.status !== 'active' ? ' (inactive; choose another or unassign)' : ''}</p>
      <div className="space-y-1"><Label htmlFor={'territory-' + staffId}>Territory (optional)</Label><Input id={'territory-' + staffId} maxLength={150} value={territory} onChange={event => setTerritory(event.target.value)} disabled={saving || !baseline} /></div>
      <div className="space-y-1"><Label htmlFor={'assignment-reason-' + staffId}>Reason for change</Label><Input id={'assignment-reason-' + staffId} value={reason} required minLength={3} maxLength={500} onChange={event => setReason(event.target.value)} disabled={saving || !baseline} /></div>
      {message && <p role="alert" className="text-sm text-destructive">{message}</p>}
      <div className="flex flex-wrap gap-2">
        <Button disabled={saving || loading || !baseline || !options || reason.trim().length < 3}>{saving ? 'Saving…' : 'Save assignment'}</Button>
        <Button type="button" variant="outline" disabled={saving} onClick={onCancel}>Close</Button>
        {!options && !loading && <Button type="button" variant="outline" onClick={() => setRevision(n => n+1)}>Retry</Button>}
      </div>
    </form>
  </section>;
}
