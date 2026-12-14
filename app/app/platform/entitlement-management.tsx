'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus, Pencil, Loader2, AlertTriangle, RefreshCw, Archive } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';

type EntitlementDefinition = {
  entitlement_key: string;
  display_name: string;
  description: string;
  entitlement_type: 'BOOLEAN' | 'QUOTA' | 'LIMIT';
  unit: string;
  default_period: 'DAY' | 'MONTH' | 'YEAR' | 'LIFETIME';
  is_active: boolean;
};

type Plan = { id: string; name: string; entitlements: Record<string, any> | null };
type UsageRow = {
  org_id: string;
  organisation_name: string;
  plan_id: string;
  plan_name: string;
  entitlement_key: string;
  display_name: string;
  used: number;
  configured_limit: number | string | null;
  unit: string;
  reset_period: string;
  period_start: string;
};

type Props = {
  plans: Plan[];
  isSuperAdmin: boolean;
  onDefinitionsChange: (definitions: EntitlementDefinition[]) => void;
};

const emptyDefinition: EntitlementDefinition = {
  entitlement_key: '',
  display_name: '',
  description: '',
  entitlement_type: 'QUOTA',
  unit: '',
  default_period: 'MONTH',
  is_active: true,
};

export default function EntitlementManagement({ plans, isSuperAdmin, onDefinitionsChange }: Props) {
  const { user } = useAuth();
  const [definitions, setDefinitions] = useState<EntitlementDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [form, setForm] = useState<EntitlementDefinition>(emptyDefinition);
  const [error, setError] = useState('');
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [impact, setImpact] = useState<any>(null);
  const [impactLoading, setImpactLoading] = useState(false);
  const [usagePlanId, setUsagePlanId] = useState('ALL');
  const [usageRows, setUsageRows] = useState<UsageRow[]>([]);
  const [usageLoading, setUsageLoading] = useState(false);

  const loadDefinitions = useCallback(async () => {
    setLoading(true);
    const { data, error: loadError } = await supabase
      .from('subscription_entitlement_definitions')
      .select('entitlement_key, display_name, description, entitlement_type, unit, default_period, is_active')
      .order('display_name');
    if (loadError) {
      toast.error('Could not load the entitlement catalogue.');
      setDefinitions([]);
    } else {
      const rows = (data ?? []) as EntitlementDefinition[];
      setDefinitions(rows);
      onDefinitionsChange(rows);
    }
    setLoading(false);
  }, [onDefinitionsChange]);

  useEffect(() => { loadDefinitions(); }, [loadDefinitions]);
  useEffect(() => {
    if (!selectedPlanId && plans.length) setSelectedPlanId(plans[0].id);
  }, [plans, selectedPlanId]);

  const openNew = () => {
    setEditingKey(null);
    setForm(emptyDefinition);
    setError('');
    setEditorOpen(true);
  };

  const openEdit = (definition: EntitlementDefinition) => {
    setEditingKey(definition.entitlement_key);
    setForm({ ...definition });
    setError('');
    setEditorOpen(true);
  };

  const saveDefinition = async () => {
    if (!user) return;
    const key = form.entitlement_key.trim().toLowerCase();
    if (!/^[a-z][a-z0-9_]{0,79}$/.test(key)) {
      setError('Use a lowercase key starting with a letter; only letters, numbers and underscores are allowed.');
      return;
    }
    if (form.display_name.trim().length < 2) {
      setError('Enter a display name with at least two characters.');
      return;
    }
    if (form.entitlement_type !== 'BOOLEAN' && !form.unit.trim()) {
      setError('A unit is required for quota and limit entitlements.');
      return;
    }
    setSaving(true);
    setError('');
    const payload = {
      entitlement_key: key,
      display_name: form.display_name.trim(),
      description: form.description.trim(),
      entitlement_type: form.entitlement_type,
      unit: form.unit.trim(),
      default_period: form.entitlement_type === 'BOOLEAN' ? 'LIFETIME' : form.default_period,
      is_active: form.is_active,
      updated_by: user.id,
      updated_at: new Date().toISOString(),
      ...(editingKey ? {} : { created_by: user.id }),
    };
    const result = editingKey
      ? await supabase.from('subscription_entitlement_definitions').update(payload).eq('entitlement_key', editingKey)
      : await supabase.from('subscription_entitlement_definitions').insert(payload);
    if (result.error) {
      setError(result.error.message);
      setSaving(false);
      return;
    }
    const previous = editingKey ? definitions.find((item) => item.entitlement_key === editingKey) : null;
    const { error: auditError } = await supabase.from('platform_audit_log').insert({
      user_id: user.id,
      action: editingKey ? 'ENTITLEMENT_DEFINITION_UPDATED' : 'ENTITLEMENT_DEFINITION_CREATED',
      entity_type: 'subscription_entitlement_definitions',
      reason: `${editingKey ? 'Updated' : 'Created'} entitlement definition: ${key}`,
      previous_value: previous,
      new_value: payload,
    });
    if (auditError) toast.warning('Definition saved, but the audit entry could not be written.');
    toast.success(editingKey ? 'Entitlement definition updated.' : 'Entitlement definition created.');
    setEditorOpen(false);
    setSaving(false);
    await loadDefinitions();
  };

  const previewImpact = async () => {
    const plan = plans.find((item) => item.id === selectedPlanId);
    if (!plan) return;
    setImpactLoading(true);
    setImpact(null);
    const { data, error: impactError } = await supabase.rpc('get_plan_entitlement_impact', {
      p_plan_id: plan.id,
      p_entitlements: plan.entitlements ?? {},
    });
    if (impactError) toast.error('Could not calculate the plan impact preview.');
    else setImpact(data);
    setImpactLoading(false);
  };

  const loadUsage = useCallback(async () => {
    setUsageLoading(true);
    const { data, error: usageError } = await supabase.rpc('get_platform_entitlement_usage', {
      p_plan_id: usagePlanId === 'ALL' ? null : usagePlanId,
    });
    if (usageError) {
      toast.error('Could not load current entitlement usage.');
      setUsageRows([]);
    } else {
      setUsageRows((data ?? []) as UsageRow[]);
    }
    setUsageLoading(false);
  }, [usagePlanId]);

  useEffect(() => { loadUsage(); }, [loadUsage]);

  const selectedPlan = plans.find((plan) => plan.id === selectedPlanId);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">Entitlement catalogue</CardTitle>
            <CardDescription>
              Define the features and limits that can be assigned to subscription plans. Retire definitions instead of deleting keys already used by customers. New feature enforcement still requires its module to call the shared entitlement engine.
            </CardDescription>
          </div>
          {isSuperAdmin && (
            <Button size="sm" onClick={openNew}>
              <Plus className="mr-1.5 h-4 w-4" /> Add definition
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading catalogue…</div>
          ) : definitions.length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground">No entitlement definitions are available.</p>
          ) : (
            <div className="space-y-2">
              {definitions.map((definition) => (
                <div key={definition.entitlement_key} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold">{definition.display_name}</p>
                      <Badge variant="outline">{definition.entitlement_type}</Badge>
                      <Badge variant={definition.is_active ? 'success' : 'secondary'}>{definition.is_active ? 'Active' : 'Retired'}</Badge>
                    </div>
                    <p className="mt-0.5 text-xs font-mono text-muted-foreground">{definition.entitlement_key}</p>
                    {definition.description && <p className="mt-1 text-xs text-muted-foreground">{definition.description}</p>}
                    <p className="mt-1 text-xs text-muted-foreground">
                      {definition.unit || 'Feature flag'} · Reset: {definition.default_period}
                    </p>
                  </div>
                  {isSuperAdmin && (
                    <Button size="sm" variant="outline" onClick={() => openEdit(definition)}>
                      <Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Plan impact preview</CardTitle>
          <CardDescription>
            Check current customers against a plan’s saved entitlement limits before publishing a change.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Select value={selectedPlanId} onValueChange={(value) => { setSelectedPlanId(value); setImpact(null); }}>
              <SelectTrigger className="sm:max-w-sm"><SelectValue placeholder="Select a subscription plan" /></SelectTrigger>
              <SelectContent>
                {plans.map((plan) => <SelectItem key={plan.id} value={plan.id}>{plan.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Button variant="outline" onClick={previewImpact} disabled={!selectedPlan || impactLoading}>
              {impactLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
              Preview impact
            </Button>
          </div>
          {impact && (
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">Active subscribers</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{impact.active_subscribers ?? 0}</p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">Potentially over limit</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{impact.affected_organisations ?? 0}</p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">Affected by entitlement</p>
                <div className="mt-1 space-y-1">
                  {Object.entries(impact.affected_by_entitlement ?? {}).length ? Object.entries(impact.affected_by_entitlement).map(([key, count]) => (
                    <p key={key} className="text-xs">{key.replace(/_/g, ' ')}: <strong>{String(count)}</strong></p>
                  )) : <p className="text-sm text-muted-foreground">No current over-limit usage detected.</p>}
                </div>
              </div>
            </div>
          )}
          <p className="flex items-start gap-2 text-xs text-muted-foreground">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Preview uses current-period usage recorded by the shared entitlement engine and active animal counts. Features that do not yet record usage through that engine cannot be assessed here.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Current entitlement usage</CardTitle>
          <CardDescription>Current-period usage recorded by the shared entitlement engine for active and trial subscriptions. Only non-zero usage is listed.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Select value={usagePlanId} onValueChange={setUsagePlanId}>
              <SelectTrigger className="w-full sm:max-w-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All active plans</SelectItem>
                {plans.map((plan) => <SelectItem key={plan.id} value={plan.id}>{plan.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Button size="sm" variant="outline" onClick={loadUsage} disabled={usageLoading}>
              {usageLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
              Refresh usage
            </Button>
            <Badge variant="outline">{usageRows.length} usage records</Badge>
          </div>
          {usageLoading ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading usage…</div>
          ) : usageRows.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No current-period usage has been recorded for this selection yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead><tr className="border-b border-border text-xs text-muted-foreground"><th className="py-2 pr-3 font-medium">Organisation</th><th className="py-2 pr-3 font-medium">Plan</th><th className="py-2 pr-3 font-medium">Entitlement</th><th className="py-2 pr-3 font-medium">Usage</th><th className="py-2 pr-3 font-medium">Reset</th></tr></thead>
                <tbody>
                  {usageRows.map((row) => (
                    <tr key={`${row.org_id}-${row.entitlement_key}-${row.period_start}`} className="border-b border-border/60 last:border-0">
                      <td className="py-2.5 pr-3 font-medium">{row.organisation_name}</td>
                      <td className="py-2.5 pr-3 text-muted-foreground">{row.plan_name}</td>
                      <td className="py-2.5 pr-3">{row.display_name}</td>
                      <td className="py-2.5 pr-3 tabular-nums">{Number(row.used).toLocaleString()} / {row.configured_limit === null || Number(row.configured_limit) === -1 ? 'Unlimited' : Number(row.configured_limit).toLocaleString()}{row.unit && row.unit.toLowerCase() !== 'unlimited' ? ` ${row.unit}` : ''}</td>
                      <td className="py-2.5 pr-3 text-muted-foreground">{row.reset_period}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={editorOpen} onOpenChange={(open) => !open && setEditorOpen(false)}>
        <DialogContent className="w-[calc(100vw-2rem)] max-h-[85dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editingKey ? 'Edit entitlement definition' : 'Add entitlement definition'}</DialogTitle>
            <DialogDescription>Use a stable key across plans and application modules. Retire a definition to prevent it being added to new plans without removing existing plan configuration.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="entitlement-key">Key</Label>
              <Input id="entitlement-key" value={form.entitlement_key} disabled={!!editingKey} onChange={(event) => setForm({ ...form, entitlement_key: event.target.value.toLowerCase().replace(/\s+/g, '_') })} placeholder="e.g. milk_records" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="entitlement-name">Display name</Label>
              <Input id="entitlement-name" value={form.display_name} onChange={(event) => setForm({ ...form, display_name: event.target.value })} placeholder="e.g. Milk records" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="entitlement-description">Description</Label>
              <Textarea id="entitlement-description" rows={2} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="What does this entitlement control?" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Type</Label>
                <Select value={form.entitlement_type} disabled={!!editingKey} onValueChange={(value) => setForm({ ...form, entitlement_type: value as EntitlementDefinition['entitlement_type'], default_period: value === 'BOOLEAN' ? 'LIFETIME' : form.default_period })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BOOLEAN">Feature access</SelectItem>
                    <SelectItem value="QUOTA">Usage quota</SelectItem>
                    <SelectItem value="LIMIT">Resource limit</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <p className="sm:col-span-2 text-xs text-muted-foreground">The key and type are fixed after creation so existing plan settings cannot silently change meaning. Add a new key if the capability’s enforcement type needs to change.</p>
              <div className="space-y-1.5">
                <Label htmlFor="entitlement-unit">Unit</Label>
                <Input id="entitlement-unit" value={form.unit} disabled={form.entitlement_type === 'BOOLEAN'} onChange={(event) => setForm({ ...form, unit: event.target.value })} placeholder="e.g. records, requests, animals" />
              </div>
              <div className="space-y-1.5">
                <Label>Default reset period</Label>
                <Select value={form.default_period} disabled={form.entitlement_type === 'BOOLEAN'} onValueChange={(value) => setForm({ ...form, default_period: value as EntitlementDefinition['default_period'] })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="DAY">Daily</SelectItem>
                    <SelectItem value="MONTH">Monthly</SelectItem>
                    <SelectItem value="YEAR">Yearly</SelectItem>
                    <SelectItem value="LIFETIME">Lifetime</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <label className="flex items-center gap-2 self-end text-sm">
                <input type="checkbox" checked={form.is_active} onChange={(event) => setForm({ ...form, is_active: event.target.checked })} className="h-4 w-4" />
                Available for new plan configuration
              </label>
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditorOpen(false)}>Cancel</Button>
            <Button onClick={saveDefinition} disabled={saving}>{saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Archive className="mr-2 h-4 w-4" />}Save definition</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
