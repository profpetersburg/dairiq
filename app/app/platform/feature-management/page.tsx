'use client';
import { useEffect, useState } from 'react';
import { useFarm } from '@/lib/farm-context';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
type Mode = 'enabled' | 'restricted' | 'disabled';
type Feature = { feature_key: string; label: string; availability: Mode };
export default function FeatureManagementPage() {
 const { isSuperAdmin } = useFarm();
 const [rows,setRows] = useState<Feature[]>([]);
 const [error,setError] = useState('');
 const [loading,setLoading] = useState(true);
 const [saving,setSaving] = useState(false);
 const [selected,setSelected] = useState<Feature|null>(null);
 const [mode,setMode] = useState<Mode>('enabled');
 const [reason,setReason] = useState('');
 async function refresh() {
  setLoading(true); setError('');
  const {data,error} = await supabase.from('platform_feature_registry').select('feature_key,label,availability').order('label');
  if(error) setError(error.message); else setRows((data || []) as Feature[]);
  setLoading(false);
 }
 useEffect(()=>{if(isSuperAdmin) void refresh();},[isSuperAdmin]);
 async function save() {
  if(!selected || saving || reason.trim().length<5 || mode===selected.availability) return;
  setSaving(true); setError('');
  try {
   const {error} = await supabase.rpc('set_platform_feature_availability',{p_feature_key:selected.feature_key,p_availability:mode,p_reason:reason.trim()});
   if(error) throw error;
   setSelected(null); setReason(''); await refresh();
  } catch(e) {setError((e as {message?:string}).message || 'Unable to save');}
  finally {setSaving(false);}
 }
 if(!isSuperAdmin) return <p>Super Admin access required.</p>;
 return <div className="space-y-4">
 <h1 className="text-2xl font-semibold">Feature Management</h1>
 <p className="text-sm text-muted-foreground">Manage AI Assistant, Farm Weather and new insurance applications. When insurance is restricted or disabled, its farmer navigation and search entries are hidden. Existing applications and policies remain accessible through their existing links; insurance administration is unaffected.</p>
 {error && <p role="alert" className="text-destructive">{error}</p>}
 <Button variant="outline" onClick={()=>void refresh()} disabled={loading||saving}>Refresh</Button>
 {loading ? <p>Loading features…</p> : rows.length===0 ? <p>No features registered yet.</p> : rows.map(row=><Card key={row.feature_key}><CardHeader><CardTitle className="text-base">{row.label}</CardTitle></CardHeader><CardContent className="flex flex-wrap items-center justify-between gap-2"><span>{row.availability}</span><Button variant="outline" disabled={saving} onClick={()=>{setSelected(row);setMode(row.availability);setReason('');}}>Change availability</Button></CardContent></Card>)}
 {selected && <Card><CardHeader><CardTitle>Change {selected.label}</CardTitle></CardHeader><CardContent className="space-y-3"><label className="block">Availability<select className="block w-full rounded border bg-background p-2" value={mode} disabled={saving} onChange={e=>setMode(e.target.value as Mode)}><option value="enabled">Enabled</option><option value="restricted">Restricted</option><option value="disabled">Disabled</option></select></label><label className="block">Reason<textarea className="block w-full rounded border bg-background p-2" value={reason} disabled={saving} onChange={e=>setReason(e.target.value)}/></label><div className="flex gap-2"><Button disabled={saving||mode===selected.availability||reason.trim().length<5} onClick={()=>void save()}>Confirm change</Button><Button variant="outline" disabled={saving} onClick={()=>setSelected(null)}>Cancel</Button></div></CardContent></Card>}
 </div>;
}
