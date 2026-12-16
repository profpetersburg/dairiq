'use client';

import { useCallback, useEffect, useState } from 'react';
import { Clock, Loader2, Save, ShieldCheck, Truck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';
import { formatMoney, formatDate } from '@/lib/marketplace';

type Rule = {
  id: string; vehicle_type: string; base_fee: number; per_km_rate: number; minimum_fee: number;
  rural_return_multiplier: number; max_load_kg: number | null; max_volume_litres: number | null; waiting_free_minutes: number; waiting_interval_minutes: number;
  waiting_fee_per_interval: number; waiting_max_fee: number; traffic_free_minutes: number;
  traffic_interval_minutes: number; traffic_fee_per_interval: number; traffic_max_fee: number; is_active: boolean;
};
type Claim = {
  claim_id: string; assignment_id: string; driver_id: string; driver_name: string; driver_phone: string;
  order_number: string; claim_type: string; delay_minutes: number; notes: string; requested_amount: number;
  status: string; approved_amount: number; created_at: string; latitude: number | null; longitude: number | null;
  gps_point_count?: number; first_gps_at?: string | null; last_gps_at?: string | null;
  latest_latitude?: number | null; latest_longitude?: number | null;
};
type RuleForm = Omit<Rule, 'id'> & { id: string; reason: string };

const VEHICLES = ['LORRY', 'MOTORBIKE', 'BICYCLE', 'PICKUP', 'VAN', 'OTHER'];
const labels: Record<string, string> = { LORRY: 'Lorry / heavy truck', MOTORBIKE: 'Motorcycle', BICYCLE: 'Bicycle', PICKUP: 'Pickup', VAN: 'Van', OTHER: 'Other vehicle' };
const emptyRule = (vehicle_type: string): RuleForm => ({
  id: '', vehicle_type, base_fee: 0, per_km_rate: 0, minimum_fee: 0, rural_return_multiplier: 1.5, max_load_kg: null, max_volume_litres: null,
  waiting_free_minutes: 15, waiting_interval_minutes: 15, waiting_fee_per_interval: 30, waiting_max_fee: 300,
  traffic_free_minutes: 15, traffic_interval_minutes: 15, traffic_fee_per_interval: 30, traffic_max_fee: 300,
  is_active: false, reason: '',
});

export default function DriverPricingTab() {
  const [rules, setRules] = useState<RuleForm[]>(VEHICLES.map(emptyRule));
  const [claims, setClaims] = useState<Claim[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<Claim | null>(null);
  const [approvedAmount, setApprovedAmount] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [driverCommissionPct, setDriverCommissionPct] = useState('0');
  const [driverCommissionReason, setDriverCommissionReason] = useState('');
  const [driverCommissionEffectiveFrom, setDriverCommissionEffectiveFrom] = useState<string | null>(null);
  const [savingDriverCommission, setSavingDriverCommission] = useState(false);
  const [rangeConfig, setRangeConfig] = useState({
    default_radius_km: 10, min_radius_km: 1, max_radius_km: 50,
    allow_driver_override: true, homeward_max_detour_km: 12,
  });
  const [driverRanges, setDriverRanges] = useState<Array<{
    driver_id: string; full_name: string; phone: string; request_radius_km: number;
    uses_override: boolean; homeward_enabled: boolean;
  }>>([]);
  const [driverRangeEdits, setDriverRangeEdits] = useState<Record<string, string>>({});
  const [rangeSettingsBusy, setRangeSettingsBusy] = useState(false);
  const [savingDriverRange, setSavingDriverRange] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [rulesRes, claimsRes, commissionRes] = await Promise.all([
      supabase.from('marketplace_driver_pricing_rules').select('*').order('vehicle_type'),
      supabase.rpc('admin_delivery_delay_claims', { p_limit: 100 }),
      supabase.from('marketplace_driver_commission_configs').select('commission_pct,effective_from').eq('currency', 'KES').is('effective_to', null).order('effective_from', { ascending: false }).limit(1),
    ]);
    if (rulesRes.error || claimsRes.error || commissionRes.error) {
      toast.error('Could not load driver pricing, commission settings or delay claims.');
    } else {
      const loadedRules = (rulesRes.data ?? []) as Rule[];
      setRules(VEHICLES.map((vehicle) => ({ ...emptyRule(vehicle), ...(loadedRules.find((r) => r.vehicle_type === vehicle) ?? {}), reason: '' })));
      setClaims((claimsRes.data ?? []) as Claim[]);
      const activeCommission = commissionRes.data?.[0];
      setDriverCommissionPct(String(activeCommission?.commission_pct ?? 0));
      setDriverCommissionEffectiveFrom(activeCommission?.effective_from ?? null);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const loadRequestRanges = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_driver_request_range_overview');
    if (error) { toast.error(error.message || 'Could not load driver request ranges.'); return; }
    const overview = data as {
      default_radius_km: number; min_radius_km: number; max_radius_km: number;
      allow_driver_override: boolean; homeward_max_detour_km: number;
      drivers: Array<{ driver_id: string; full_name: string; phone: string; request_radius_km: number; uses_override: boolean; homeward_enabled: boolean }>;
    };
    setRangeConfig({
      default_radius_km: overview.default_radius_km,
      min_radius_km: overview.min_radius_km,
      max_radius_km: overview.max_radius_km,
      allow_driver_override: overview.allow_driver_override,
      homeward_max_detour_km: overview.homeward_max_detour_km,
    });
    setDriverRanges(overview.drivers ?? []);
  }, []);

  useEffect(() => { void loadRequestRanges(); }, [loadRequestRanges]);

  const saveRangeSettings = async () => {
    setRangeSettingsBusy(true);
    const { error } = await supabase.rpc('admin_update_driver_request_range_settings', {
      p_default_radius_km: Number(rangeConfig.default_radius_km),
      p_min_radius_km: Number(rangeConfig.min_radius_km),
      p_max_radius_km: Number(rangeConfig.max_radius_km),
      p_allow_driver_override: rangeConfig.allow_driver_override,
      p_homeward_max_detour_km: Number(rangeConfig.homeward_max_detour_km),
    });
    setRangeSettingsBusy(false);
    if (error) { toast.error(error.message || 'Could not save driver range settings.'); return; }
    toast.success('Central driver request range settings saved.');
    await loadRequestRanges();
  };

  const saveDriverRange = async (driverId: string, useDefault = false) => {
    setSavingDriverRange(driverId);
    const radius = useDefault ? null : Number(driverRangeEdits[driverId]);
    if (!useDefault && (!Number.isFinite(radius) || radius! < rangeConfig.min_radius_km || radius! > rangeConfig.max_radius_km)) {
      setSavingDriverRange(null);
      toast.error(`Choose a range between ${rangeConfig.min_radius_km} and ${rangeConfig.max_radius_km} km.`);
      return;
    }
    const { error } = await supabase.rpc('admin_set_driver_request_radius', {
      p_driver_id: driverId, p_request_radius_km: radius,
    });
    setSavingDriverRange(null);
    if (error) { toast.error(error.message || 'Could not update this driver range.'); return; }
    toast.success(useDefault ? 'Driver now uses the platform default range.' : 'Driver request range updated.');
    setDriverRangeEdits((current) => { const next = { ...current }; delete next[driverId]; return next; });
    await loadRequestRanges();
  };

  const updateRule = (vehicle: string, patch: Partial<RuleForm>) => {
    setRules((current) => current.map((r) => r.vehicle_type === vehicle ? { ...r, ...patch } : r));
  };

  const saveRule = async (rule: RuleForm) => {
    if (rule.reason.trim().length < 5) {
      toast.error('Enter a reason for the pricing change (at least 5 characters).');
      return;
    }
    if (rule.is_active && (!rule.max_load_kg || rule.max_load_kg <= 0)) {
      toast.error('Set a maximum payload in kg before making this vehicle available.');
      return;
    }
    if (rule.max_load_kg != null && rule.max_load_kg <= 0 || rule.max_volume_litres != null && rule.max_volume_litres <= 0) {
      toast.error('Vehicle payload and volume capacities must be positive values.');
      return;
    }
    const numeric = [rule.base_fee, rule.per_km_rate, rule.minimum_fee, rule.rural_return_multiplier,
      rule.waiting_free_minutes, rule.waiting_interval_minutes, rule.waiting_fee_per_interval, rule.waiting_max_fee,
      rule.traffic_free_minutes, rule.traffic_interval_minutes, rule.traffic_fee_per_interval, rule.traffic_max_fee];
    if (numeric.some((v) => !Number.isFinite(Number(v)) || Number(v) < 0) ||
        rule.rural_return_multiplier < 1 || rule.rural_return_multiplier > 3 ||
        rule.waiting_interval_minutes < 1 || rule.traffic_interval_minutes < 1) {
      toast.error('Check the pricing values. Multipliers must be 1–3 and intervals must be at least one minute.');
      return;
    }
    setSaving(rule.vehicle_type);
    const { error } = await supabase.rpc('set_marketplace_driver_pricing_capacity', {
      p_vehicle_type: rule.vehicle_type, p_base_fee: Number(rule.base_fee), p_per_km_rate: Number(rule.per_km_rate),
      p_minimum_fee: Number(rule.minimum_fee), p_rural_return_multiplier: Number(rule.rural_return_multiplier),
      p_waiting_free_minutes: Number(rule.waiting_free_minutes), p_waiting_interval_minutes: Number(rule.waiting_interval_minutes),
      p_waiting_fee_per_interval: Number(rule.waiting_fee_per_interval), p_waiting_max_fee: Number(rule.waiting_max_fee),
      p_traffic_free_minutes: Number(rule.traffic_free_minutes), p_traffic_interval_minutes: Number(rule.traffic_interval_minutes),
      p_traffic_fee_per_interval: Number(rule.traffic_fee_per_interval), p_traffic_max_fee: Number(rule.traffic_max_fee),
      p_is_active: rule.is_active, p_reason: rule.reason.trim(),
      p_max_load_kg: rule.max_load_kg == null ? null : Number(rule.max_load_kg),
      p_max_volume_litres: rule.max_volume_litres == null ? null : Number(rule.max_volume_litres),
    });
    setSaving(null);
    if (error) { toast.error(error.message || 'Could not save pricing.'); return; }
    toast.success(`${labels[rule.vehicle_type]} pricing saved.`);
    await load();
  };

  const saveDriverCommission = async () => {
    const pct = Number(driverCommissionPct);
    if (!Number.isFinite(pct) || pct < 0 || pct > 30 || Math.round(pct * 2) !== pct * 2) {
      toast.error('Driver commission must be between 0% and 30%, in 0.5% increments.');
      return;
    }
    if (driverCommissionReason.trim().length < 5) {
      toast.error('Enter a reason for this commission change (at least 5 characters).');
      return;
    }
    setSavingDriverCommission(true);
    const { error } = await supabase.rpc('set_marketplace_driver_commission', {
      p_commission_pct: pct,
      p_reason: driverCommissionReason.trim(),
      p_currency: 'KES',
    });
    setSavingDriverCommission(false);
    if (error) {
      toast.error(error.message || 'Could not save driver commission.');
      return;
    }
    toast.success('Driver commission configuration saved.');
    setDriverCommissionReason('');
    await load();
  };

  const openReview = (claim: Claim) => {
    setReviewing(claim);
    setApprovedAmount(String(claim.requested_amount));
    setReviewNotes('');
  };

  const decide = async (status: 'APPROVED' | 'REJECTED') => {
    if (!reviewing) return;
    const amount = status === 'APPROVED' ? Number(approvedAmount) : 0;
    if (status === 'APPROVED' && (!Number.isFinite(amount) || amount < 0 || amount > reviewing.requested_amount)) {
      toast.error('Approved amount must be between zero and the requested allowance.');
      return;
    }
    setDecisionBusy(true);
    const { error } = await supabase.rpc('review_delivery_delay_claim', {
      p_claim_id: reviewing.claim_id, p_status: status,
      p_approved_amount: status === 'APPROVED' ? amount : 0,
      p_review_notes: reviewNotes.trim() || null,
    });
    setDecisionBusy(false);
    if (error) { toast.error(error.message || 'Could not review the claim.'); return; }
    toast.success(status === 'APPROVED' ? 'Driver compensation approved.' : 'Delay claim rejected.');
    setReviewing(null);
    await load();
  };

  if (loading) return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-lg font-bold">Driver pricing & delay compensation</h2>
        <p className="mt-1 text-sm text-muted-foreground">Configure KES earnings by vehicle, rural return distance, waiting allowances and verified traffic delays.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Driver request range & Homeward policy</CardTitle>
          <CardDescription>Set the platform-wide default and permitted driver range. Drivers may choose their own range when overrides are enabled. Individual driver ranges can also be centrally overridden here.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {([
              ['default_radius_km', 'Default range (km)'],
              ['min_radius_km', 'Minimum range (km)'],
              ['max_radius_km', 'Maximum range (km)'],
              ['homeward_max_detour_km', 'Homeward detour allowance (km)'],
            ] as const).map(([key, label]) => (
              <div key={key} className="space-y-1">
                <Label>{label}</Label>
                <Input type="number" min="0.5" step="0.5" value={rangeConfig[key]}
                  onChange={(event) => setRangeConfig((current) => ({ ...current, [key]: Number(event.target.value) }))} />
              </div>
            ))}
            <div className="flex items-center gap-2 pt-5">
              <input id="allow-driver-range" type="checkbox" checked={rangeConfig.allow_driver_override}
                onChange={(event) => setRangeConfig((current) => ({ ...current, allow_driver_override: event.target.checked }))} />
              <Label htmlFor="allow-driver-range">Allow driver overrides</Label>
            </div>
          </div>
          <div className="flex justify-end">
            <Button onClick={() => void saveRangeSettings()} disabled={rangeSettingsBusy}>
              {rangeSettingsBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              Save central range policy
            </Button>
          </div>
          <div className="border-t pt-4">
            <div className="mb-3">
              <p className="text-sm font-semibold">Individual driver ranges</p>
              <p className="text-xs text-muted-foreground">Set a driver-specific range or reset them to the platform default. Homeward status is shown for operational visibility; private home addresses and coordinates are never displayed here.</p>
            </div>
            <div className="space-y-2">
              {driverRanges.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">No active drivers found.</p> : driverRanges.map((driver) => (
                <div key={driver.driver_id} className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{driver.full_name}</p>
                    <p className="text-xs text-muted-foreground">{driver.phone} · {driver.homeward_enabled ? 'Homeward mode active' : 'Homeward mode off'} · {driver.uses_override ? 'Individual range' : 'Platform default'}</p>
                  </div>
                  <div className="flex items-end gap-2">
                    <div className="w-28 space-y-1">
                      <Label className="text-xs">Range (km)</Label>
                      <Input type="number" min={rangeConfig.min_radius_km} max={rangeConfig.max_radius_km} step="0.5"
                        value={driverRangeEdits[driver.driver_id] ?? String(driver.request_radius_km)}
                        onChange={(event) => setDriverRangeEdits((current) => ({ ...current, [driver.driver_id]: event.target.value }))} />
                    </div>
                    <Button size="sm" disabled={savingDriverRange === driver.driver_id || !rangeConfig.allow_driver_override}
                      onClick={() => void saveDriverRange(driver.driver_id)}>
                      {savingDriverRange === driver.driver_id ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Set'}
                    </Button>
                    <Button size="sm" variant="outline" disabled={savingDriverRange === driver.driver_id}
                      onClick={() => void saveDriverRange(driver.driver_id, true)}>Default</Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Truck className="h-4 w-4" />Vehicle rates</CardTitle><CardDescription>These rates are snapshots on each new assignment. Existing accepted jobs are not repriced.</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-muted-foreground">A vehicle type must have a centrally configured maximum payload before it can be offered at checkout. Add cargo volume limits where vehicle space is a constraint.</p>
          {rules.map((r) => (
            <div key={r.vehicle_type} className="space-y-3 rounded-lg border border-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">{labels[r.vehicle_type]}</p>
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={r.is_active} onChange={(e) => updateRule(r.vehicle_type, { is_active: e.target.checked })} /> Available for assignments</label>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                {([
                  ['base_fee','Base fee (KES)'],['per_km_rate','Rate per km (KES)'],['minimum_fee','Minimum payout (KES)'],
                  ['rural_return_multiplier','Rural distance multiplier'],
                  ['max_load_kg','Maximum payload (kg)'],['max_volume_litres','Maximum cargo volume (litres)'],
                  ['waiting_free_minutes','Free waiting (minutes)'],['waiting_interval_minutes','Waiting interval (minutes)'],
                  ['waiting_fee_per_interval','Waiting fee per interval (KES)'],['waiting_max_fee','Waiting cap (KES)'],
                  ['traffic_free_minutes','Free traffic delay (minutes)'],['traffic_interval_minutes','Traffic interval (minutes)'],
                  ['traffic_fee_per_interval','Traffic fee per interval (KES)'],['traffic_max_fee','Traffic cap (KES)'],
                ] as [keyof RuleForm,string][]).map(([key,label]) => (
                  <div key={key} className="space-y-1"><Label className="text-xs">{label}</Label><Input type="number" min="0" step={key === 'rural_return_multiplier' ? '0.1' : '1'} value={r[key] == null ? '' : String(r[key])} onChange={(e) => updateRule(r.vehicle_type, { [key]: e.target.value === '' ? null : Number(e.target.value) } as Partial<RuleForm>)} /></div>
                ))}
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="flex-1 space-y-1"><Label className="text-xs">Reason for change (audit record)</Label><Input value={r.reason} onChange={(e) => updateRule(r.vehicle_type, { reason: e.target.value })} placeholder="e.g. Initial Kenya pilot rates" /></div>
                <Button size="sm" disabled={saving === r.vehicle_type} onClick={() => void saveRule(r)}>{saving === r.vehicle_type ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}Save rates</Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><ShieldCheck className="h-4 w-4" />Driver commission</CardTitle>
          <CardDescription>Commission is deducted from completed driver earnings, separately from supplier commission. The rate is snapshotted when a driver is assigned; changes affect new assignments only.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Driver commission rate (%) · KES</Label>
              <Input type="number" min="0" max="30" step="0.5" value={driverCommissionPct} onChange={(e) => setDriverCommissionPct(e.target.value)} />
              <p className="text-xs text-muted-foreground">Allowed range: 0%–30%, in 0.5% increments. Set 0% to disable commission for new assignments.</p>
              {driverCommissionEffectiveFrom && <p className="text-xs text-muted-foreground">Current rate effective from {formatDate(driverCommissionEffectiveFrom)}.</p>}
            </div>
            <div className="space-y-1">
              <Label>Reason for change (audit record)</Label>
              <Textarea value={driverCommissionReason} onChange={(e) => setDriverCommissionReason(e.target.value)} placeholder="e.g. Introduce driver platform commission" />
            </div>
          </div>
          <div className="flex justify-end">
            <Button disabled={savingDriverCommission} onClick={() => void saveDriverCommission()}>
              {savingDriverCommission ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              Save driver commission
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Clock className="h-4 w-4" />Delay claims</CardTitle><CardDescription>GPS alone does not approve compensation. Review the driver's reason and route evidence before approving.</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          {claims.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">No delay claims have been submitted.</p> : claims.map((claim) => (
            <div key={claim.claim_id} className="flex flex-col gap-3 rounded-lg border border-border p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2"><p className="font-medium">{claim.driver_name}</p><Badge variant="outline">{claim.status}</Badge><Badge variant="secondary">{claim.claim_type.replaceAll('_',' ')}</Badge></div>
                <p className="text-xs text-muted-foreground">Order {claim.order_number} · {claim.delay_minutes} minutes · {formatDate(claim.created_at)}</p>
                <p className="text-sm">{claim.notes}</p>
                <p className="text-xs text-muted-foreground">Requested: {formatMoney(claim.requested_amount, 'KES')}{claim.status === 'APPROVED' ? ` · Approved: ${formatMoney(claim.approved_amount,'KES')}` : ''}</p>
                <p className="text-xs text-muted-foreground">
                  {claim.gps_point_count ? `Consented GPS history: ${claim.gps_point_count} points · ${claim.first_gps_at ? formatDate(claim.first_gps_at) : '—'} to ${claim.last_gps_at ? formatDate(claim.last_gps_at) : '—'}` : 'No consented GPS route history available for this delivery.'}
                </p>
                {claim.latest_latitude != null && claim.latest_longitude != null && (
                  <a className="text-xs font-medium text-primary hover:underline" href={`https://www.google.com/maps/search/?api=1&query=${claim.latest_latitude},${claim.latest_longitude}`} target="_blank" rel="noopener noreferrer">Open latest recorded location</a>
                )}
              </div>
              {claim.status === 'PENDING' && <Button size="sm" variant="outline" onClick={() => openReview(claim)}>Review claim</Button>}
            </div>
          ))}
        </CardContent>
      </Card>

      <Dialog open={Boolean(reviewing)} onOpenChange={(open) => !open && setReviewing(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Review driver delay claim</DialogTitle><DialogDescription>{reviewing?.driver_name} · Order {reviewing?.order_number} · {reviewing?.delay_minutes} minutes</DialogDescription></DialogHeader>
          {reviewing && <div className="space-y-3">
            <div className="rounded-md bg-muted/40 p-3 text-sm">{reviewing.notes}<p className="mt-1 text-xs text-muted-foreground">Requested allowance: {formatMoney(reviewing.requested_amount,'KES')}</p></div>
            {reviewing.latitude != null && reviewing.longitude != null && <p className="text-xs text-muted-foreground">Incident coordinates: {reviewing.latitude.toFixed(5)}, {reviewing.longitude.toFixed(5)}</p>}
            <div className="space-y-1"><Label>Approved amount (KES)</Label><Input type="number" min="0" max={reviewing.requested_amount} value={approvedAmount} onChange={(e) => setApprovedAmount(e.target.value)} /></div>
            <div className="space-y-1"><Label>Review notes</Label><Textarea value={reviewNotes} onChange={(e) => setReviewNotes(e.target.value)} /></div>
          </div>}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" disabled={decisionBusy} onClick={() => void decide('REJECTED')}>Reject</Button>
            <Button disabled={decisionBusy} onClick={() => void decide('APPROVED')}>{decisionBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-2 h-4 w-4" />}Approve allowance</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
