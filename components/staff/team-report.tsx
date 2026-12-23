'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { formatPerformanceKes, nairobiPerformanceMonth, performanceConversion, validPerformanceMonth } from '@/lib/staff-sales-performance';
import { targetAchievement } from '@/lib/staff-sales-targets';

type Metrics = { referred: number; qualified: number; target: number; targetActual: number; remaining: number; configured: number };
type Sales = { firstSales: number; firstSalesMinor: string };
type Member = Metrics & Sales & { id: string; staffCode: string; name: string; territory: string | null; status: string; workspaceRole: string; managerName: string | null };
type TeamReport = {
  period: string; asOf: string; workspaceRole: string; totalStaff: number;
  summary: Metrics & Sales;
  categories: (Metrics & { acquisitionType: string })[];
  staff: Member[];
};
const PAGE_SIZE = 25;
const labels: Record<string,string> = { farmer: 'Farmers', driver: 'Drivers', vet: 'Veterinarians', supplier: 'Suppliers' };
const roleLabels: Record<string,string> = { sales_agent: 'Sales agent', sales_manager: 'Sales manager', regional_manager: 'Regional manager' };

function Progress({ metrics }: { metrics: Metrics }) {
  return <div className="space-y-1 text-xs text-muted-foreground">
    <p>{metrics.referred} referred · {metrics.qualified} qualified · {performanceConversion(metrics.qualified,metrics.referred)} conversion</p>
    {metrics.configured > 0 ? <>
      <div className="flex flex-wrap justify-between gap-1"><span>{metrics.targetActual}/{metrics.target} target</span><span className="font-semibold text-foreground">{targetAchievement(metrics.targetActual,metrics.target)}</span></div>
      <div className="h-1.5 rounded-full bg-muted" role="progressbar" aria-label="Target achievement" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100,Math.round(metrics.targetActual/metrics.target*100))}>
        <div className="h-full rounded-full bg-primary" style={{ width: Math.min(100,metrics.targetActual/metrics.target*100)+'%' }} />
      </div>
      <p>{metrics.remaining} remaining across assigned targets</p>
    </> : <p>No targets assigned</p>}
  </div>;
}

export function StaffTeamReport({ regional, onUnauthorized }: { regional: boolean; onUnauthorized: () => Promise<void> }) {
  const [month, setMonth] = useState(() => nairobiPerformanceMonth());
  const [offset, setOffset] = useState(0);
  const [report, setReport] = useState<TeamReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let live = true;
    let inFlight = false;
    let lastRequest = 0;
    setReport(null);
    setError('');
    setLoading(true);
    const load = async () => {
      if (!live || inFlight || !validPerformanceMonth(month)) return;
      inFlight = true;
      lastRequest = Date.now();
      try {
        const response = await supabase.rpc('get_my_staff_team_report', { p_period: month+'-01', p_limit: PAGE_SIZE, p_offset: offset });
        if (!live) return;
        if (response.error) {
          setReport(null);
          if (response.error.code === '42501') { setError('Team access has changed.'); void onUnauthorized(); }
          else setError('Could not load team performance. Try again.');
          return;
        }
        const data = response.data as TeamReport | null;
        if (!data || !Array.isArray(data.staff) || !Array.isArray(data.categories) || !data.summary) throw new Error('Incomplete team report');
        setReport(data);
        setError('');
      } catch {
        if (live) { setReport(null); setError('Could not load team performance. Try again.'); }
      } finally {
        inFlight = false;
        if (live) setLoading(false);
      }
    };
    if (validPerformanceMonth(month)) void load();
    else { setLoading(false); setError('Select a valid month up to the current Nairobi month.'); }
    // Refresh access/assignment changes on return, with one bounded visible-tab check every two minutes.
    const recheck = () => { if (!document.hidden && Date.now()-lastRequest>=120000) void load(); };
    const onVisible = () => { if (!document.hidden && Date.now()-lastRequest>=5000) void load(); };
    const timer = window.setInterval(recheck,120000);
    window.addEventListener('focus',onVisible);
    document.addEventListener('visibilitychange',onVisible);
    return () => { live=false; window.clearInterval(timer); window.removeEventListener('focus',onVisible); document.removeEventListener('visibilitychange',onVisible); };
  }, [month,offset,revision,onUnauthorized]);

  return <section className="space-y-4 rounded-xl border p-4" aria-label="Team sales performance">
    <div className="space-y-1">
      <h2 className="text-lg font-semibold">{regional ? 'Regional performance' : 'Team performance'}</h2>
      <p className="text-xs text-muted-foreground">Only staff currently assigned to your {regional ? 'region' : 'team'} are included. Reports are read-only; personal commission and payout records remain private.</p>
    </div>
    <div className="flex flex-wrap items-end gap-2">
      <div className="min-w-0 flex-1 space-y-1"><Label htmlFor="team-performance-month">Reporting month (EAT)</Label>
        <Input id="team-performance-month" type="month" min="2000-01" max={nairobiPerformanceMonth()} value={month} onChange={event => { setMonth(event.target.value); setOffset(0); }} />
      </div>
      <Button size="sm" variant="outline" disabled={loading || !validPerformanceMonth(month)} onClick={() => setRevision(n=>n+1)}>Refresh</Button>
    </div>
    {loading && <p role="status" className="text-sm text-muted-foreground">Loading team report…</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {report && <>
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Assigned staff</p><p className="text-xl font-semibold">{report.totalStaff}</p></div>
        <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Qualified acquisitions</p><p className="text-xl font-semibold">{report.summary.qualified}</p></div>
        <div className="col-span-2 rounded-lg border p-3"><p className="text-xs text-muted-foreground">Verified first subscription sales in payment month</p>
          <p className="break-words text-lg font-semibold">{formatPerformanceKes(report.summary.firstSalesMinor)}</p><p className="text-xs text-muted-foreground">{report.summary.firstSales} first sales</p></div>
        <div className="col-span-2 rounded-lg border p-3"><p className="mb-2 text-sm font-semibold">Target achievement</p><Progress metrics={report.summary} /></div>
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Acquisition by category</h3>
        <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
          {report.categories.map(category => <div className="space-y-2 rounded-lg border p-2" key={category.acquisitionType}>
            <p className="text-sm font-medium">{labels[category.acquisitionType] || category.acquisitionType}</p><Progress metrics={category} />
          </div>)}
        </div>
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Individual performance</h3>
        {report.totalStaff === 0 && <p className="rounded-lg bg-muted/40 p-3 text-sm">No staff are assigned to you yet. Ask the Super Admin to configure your reporting lines.</p>}
        {report.staff.map(member => <article className="space-y-2 rounded-lg border p-3" key={member.id}>
          <div><p className="break-words font-semibold">{member.name} <span className="text-xs font-normal text-muted-foreground">· {member.status}</span></p>
            <p className="break-words text-xs text-muted-foreground">{member.staffCode} · {roleLabels[member.workspaceRole] || member.workspaceRole} · {member.territory || 'No territory'}</p>
            {regional && member.managerName && <p className="text-xs text-muted-foreground">Reports to {member.managerName}</p>}
          </div>
          <Progress metrics={member} />
          <p className="text-xs">First subscription sales: {formatPerformanceKes(member.firstSalesMinor)} ({member.firstSales})</p>
        </article>)}
        {report.totalStaff>PAGE_SIZE && <div className="flex items-center justify-between gap-2">
          <Button size="sm" variant="outline" disabled={loading || offset===0} onClick={()=>setOffset(n=>Math.max(0,n-PAGE_SIZE))}>Previous</Button>
          <span className="text-xs text-muted-foreground">{Math.min(offset+1,report.totalStaff)}–{Math.min(offset+PAGE_SIZE,report.totalStaff)} of {report.totalStaff}</span>
          <Button size="sm" variant="outline" disabled={loading || offset+PAGE_SIZE>=report.totalStaff} onClick={()=>setOffset(n=>n+PAGE_SIZE)}>Next</Button>
        </div>}
      </div>
      <p className="text-xs text-muted-foreground">Targets measure the original referral month using current qualifying evidence. Refunds can reduce results. Last checked {new Date(report.asOf).toLocaleString('en-KE',{timeZone:'Africa/Nairobi'})} EAT.</p>
    </>}
  </section>;
}
