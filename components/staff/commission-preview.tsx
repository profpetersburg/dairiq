import { Button } from '@/components/ui/button';

export type StaffCommissionPreview = {
  currency: 'KES'; payable: false; estimatedMinor: number; snapshotMinor: number;
  snapshotCount: number; staleSnapshots: number;
  types: { type: string; referred: number; qualified: number; eligibleEvents: number; threshold: number; estimatedMinor: number }[];
};

const names: Record<string,string> = { farmer:'Farm organisations',driver:'Drivers',vet:'Veterinarians',supplier:'Suppliers' };
function money(minor: number) {
  return new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES',minimumFractionDigits:2}).format(minor/100);
}
export function CommissionPreview({ preview, onRefresh, onCapture, busy }: { preview: StaffCommissionPreview; onRefresh?: () => void; onCapture?: () => void; busy?: boolean }) {
  return <section className="space-y-3 rounded-xl border bg-card p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">Commission qualification preview</h2>
      {onRefresh && <Button variant="outline" size="sm" disabled={busy} onClick={onRefresh}>Refresh</Button>}
    </div>
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">Estimated at draft rates</p>
      <p className="text-2xl font-semibold tabular-nums">{money(preview.estimatedMinor)}</p>
      <p className="text-xs text-muted-foreground">Estimates are not additional earnings. Check the separate ledger for approved, held or reversed amounts.</p>
    </div>
    <div data-staff-metrics="detail" className="grid gap-3">
      {preview.types.map(t => <div key={t.type} data-staff-metric className="rounded-tile border p-3 text-sm space-y-1">
        <p className="font-medium">{names[t.type] || t.type}</p>
        <p className="font-semibold tabular-nums">{money(t.estimatedMinor)}</p>
        <p className="text-xs text-muted-foreground">{t.qualified} of {t.referred} referred accounts meet the threshold</p>
        <p className="text-xs text-muted-foreground">{t.eligibleEvents} eligible events · {t.threshold} required per account</p>
      </div>)}
    </div>
    <div className="rounded-lg border p-3 text-sm space-y-1">
      <p className="font-medium">Captured review snapshots</p>
      <p>{preview.snapshotCount} snapshots · {money(preview.snapshotMinor)} with current evidence</p>
      {preview.staleSnapshots>0 && <p className="text-destructive">{preview.staleSnapshots} need reassessment because the underlying evidence changed.</p>}
      <p className="text-xs text-muted-foreground">Snapshots preserve rates and evidence. Review and approve each qualifying acquisition in the ledger before it can become earnings.</p>
    </div>
    {onCapture && <Button size="sm" variant="outline" disabled={busy} onClick={onCapture}>Capture non-payable review snapshots</Button>}
  </section>;
}
