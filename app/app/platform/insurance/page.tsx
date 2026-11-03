'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Umbrella, Loader2, Shield, CheckCircle2, XCircle, AlertTriangle,
  RefreshCw, Activity, FileText, KeyRound, Building2, Package,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { supabase } from '@/lib/supabase';
import { useFarm } from '@/lib/farm-context';
import { usePreferences } from '@/lib/preferences-context';
import { toast } from 'sonner';
import { connectModela, type InsuranceApplication, type ConnectionReport } from '@/lib/insurance';

type Overview = {
  total_applications: number;
  draft: number;
  submitted: number;
  underwriting: number;
  quotations_available: number;
  payments_pending: number;
  active_policies: number;
  issued_policies: number;
  failed: number;
};

type LogEntry = {
  id: string;
  api_endpoint: string;
  request_method: string;
  application_id: string | null;
  modela_order_id: string | null;
  http_status: number | null;
  error_details: string | null;
  retry_count: number;
  processing_status: string;
  request_timestamp: string;
  response_time_ms: number | null;
};

export default function InsuranceAdminPage() {
  const { t } = usePreferences();
  const { isInsuranceAdmin } = useFarm();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [apps, setApps] = useState<InsuranceApplication[]>([]);
  const [logEntries, setLogEntries] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState<ConnectionReport | null>(null);
  const [testing, setTesting] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    const [overviewRes, appsRes, logRes] = await Promise.all([
      supabase.rpc('admin_insurance_overview'),
      supabase.from('insurance_applications').select('*').order('created_at', { ascending: false }).limit(50),
      supabase.rpc('admin_integration_log', { p_limit: 50 }),
    ]);
    if (overviewRes.data) {
      const d = Array.isArray(overviewRes.data) ? overviewRes.data[0] : overviewRes.data;
      setOverview(d as Overview);
    }
    setApps((appsRes.data || []) as InsuranceApplication[]);
    setLogEntries((logRes.data || []) as LogEntry[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (isInsuranceAdmin) loadAll();
  }, [isInsuranceAdmin, loadAll]);

  const handleConnect = async () => {
    setTesting(true);
    try {
      const result = await connectModela();
      setReport(result);
      if (result.sandbox) {
        toast.info(t('insurance.admin.sandbox'));
      } else if (result.connected) {
        toast.success(t('insurance.admin.allStepsPassed'));
      } else {
        toast.error(t('insurance.admin.connectionFailed'));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Connection failed';
      setReport({
        authentication: { success: false, detail: msg },
        identity: { success: false, detail: 'Skipped — authentication did not succeed' },
        products: { success: false, detail: 'Skipped — authentication did not succeed' },
        connected: false,
        sandbox: false,
        timestamp: new Date().toISOString(),
        total_ms: 0,
      });
      toast.error(t('insurance.admin.connectionFailed'));
    }
    setTesting(false);
  };

  if (!isInsuranceAdmin) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <Shield className="h-12 w-12 text-muted-foreground mb-4" />
        <p className="text-muted-foreground">{t('platform.accessRestricted')}</p>
      </div>
    );
  }

  const stats: Array<{ key: string; value: number; icon: typeof Umbrella; tone: string }> = [
    { key: 'totalApplications', value: overview?.total_applications || 0, icon: Umbrella, tone: 'text-primary' },
    { key: 'draft', value: overview?.draft || 0, icon: FileText, tone: 'text-muted-foreground' },
    { key: 'submitted', value: overview?.submitted || 0, icon: FileText, tone: 'text-muted-foreground' },
    { key: 'underwriting', value: overview?.underwriting || 0, icon: Activity, tone: 'text-warning' },
    { key: 'quotations', value: overview?.quotations_available || 0, icon: AlertTriangle, tone: 'text-warning' },
    { key: 'payments', value: overview?.payments_pending || 0, icon: Activity, tone: 'text-warning' },
    { key: 'activePolicies', value: overview?.active_policies || 0, icon: CheckCircle2, tone: 'text-success' },
    { key: 'issuedPolicies', value: overview?.issued_policies || 0, icon: CheckCircle2, tone: 'text-success' },
    { key: 'failed', value: overview?.failed || 0, icon: XCircle, tone: 'text-destructive' },
  ];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-2xl font-bold">{t('insurance.adminTitle')}</h1>
        <p className="text-sm text-muted-foreground mt-0.5">{t('insurance.adminSubtitle')}</p>
      </div>

      {/* Connection test panel */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <RefreshCw className="h-4 w-4" />
            {t('insurance.admin.connectionTest')}
          </CardTitle>
          <CardDescription>{t('insurance.admin.connectionTestHint')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button onClick={handleConnect} disabled={testing}>
            {testing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
            {testing ? t('insurance.admin.connecting') : t('insurance.admin.connectToModela')}
          </Button>

          {report && (
            <div className="space-y-3 pt-2">
              {/* Overall status */}
              <div className="flex items-center gap-2 rounded-lg border p-3">
                {report.sandbox ? (
                  <AlertTriangle className="h-5 w-5 text-warning shrink-0" />
                ) : report.connected ? (
                  <CheckCircle2 className="h-5 w-5 text-success shrink-0" />
                ) : (
                  <XCircle className="h-5 w-5 text-destructive shrink-0" />
                )}
                <div className="flex-1">
                  <p className="text-sm font-medium">
                    {report.sandbox
                      ? t('insurance.admin.sandbox')
                      : report.connected
                        ? t('insurance.admin.connected')
                        : t('insurance.admin.disconnected')}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(report.timestamp).toLocaleString()} · {report.total_ms}ms
                  </p>
                </div>
              </div>

              {/* Per-step results */}
              <ConnectionStep
                icon={KeyRound}
                label={t('insurance.admin.stepAuth')}
                success={report.authentication.success}
                detail={report.authentication.detail}
              />
              <ConnectionStep
                icon={Building2}
                label={t('insurance.admin.stepIdentity')}
                success={report.identity.success}
                detail={report.identity.detail}
              >
                {report.identity.data && (
                  <pre className="mt-2 text-xs bg-muted rounded p-2 overflow-auto max-h-32">
                    {JSON.stringify(report.identity.data, null, 2)}
                  </pre>
                )}
              </ConnectionStep>
              <ConnectionStep
                icon={Package}
                label={t('insurance.admin.stepProducts')}
                success={report.products.success}
                detail={report.products.detail}
              >
                {report.products.data && report.products.data.length > 0 && (
                  <div className="mt-2 space-y-1">
                    {report.products.data.map((p, i) => {
                      const prod = p as Record<string, unknown>;
                      return (
                        <div key={i} className="text-xs border rounded px-2 py-1.5">
                          <span className="font-medium">{String(prod.name || prod.product_name || 'Product')}</span>
                          <span className="text-muted-foreground ml-2">ID: {String(prod.id || prod.product_id || '—')}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </ConnectionStep>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button asChild variant="outline" size="sm">
          <Link href="/app/platform/insurance/logs">
            <Activity className="h-4 w-4 mr-2" />
            {t('insurance.admin.viewLogs')}
          </Link>
        </Button>
      </div>

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">{t('insurance.admin.overview')}</TabsTrigger>
          <TabsTrigger value="applications">{t('insurance.admin.applications')}</TabsTrigger>
          <TabsTrigger value="log">{t('insurance.admin.integrationLog')}</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-3">
          {loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[...Array(9)].map((_, i) => <div key={i} className="h-20 rounded-lg bg-muted animate-pulse" />)}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {stats.map((stat) => {
                const Icon = stat.icon;
                return (
                  <Card key={stat.key} className="p-4">
                    <div className="flex items-center gap-2">
                      <Icon className={`h-4 w-4 ${stat.tone}`} />
                      <p className="text-xs font-medium text-muted-foreground">{t(`insurance.admin.${stat.key}`)}</p>
                    </div>
                    <p className="mt-1 font-display text-2xl font-bold">{stat.value}</p>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="applications" className="space-y-3">
          {loading ? (
            <div className="space-y-2">
              {[...Array(3)].map((_, i) => <div key={i} className="h-16 rounded-lg bg-muted animate-pulse" />)}
            </div>
          ) : apps.length === 0 ? (
            <Card><CardContent className="py-12 text-center text-muted-foreground">{t('insurance.admin.noApplications')}</CardContent></Card>
          ) : (
            apps.map((app) => (
              <Card key={app.id} className="p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium truncate">{app.application_reference}</p>
                    <div className="flex items-center gap-2 mt-1">
                      <Badge variant="outline" className="text-xs">{t(`insurance.status.${app.status}`)}</Badge>
                      {app.modela_order_id && <span className="text-xs text-muted-foreground">Order: {app.modela_order_id}</span>}
                      <span className="text-xs text-muted-foreground">{new Date(app.created_at).toLocaleDateString()}</span>
                    </div>
                  </div>
                </div>
              </Card>
            ))
          )}
        </TabsContent>

        <TabsContent value="log" className="space-y-3">
          {loading ? (
            <div className="space-y-2">
              {[...Array(3)].map((_, i) => <div key={i} className="h-12 rounded-lg bg-muted animate-pulse" />)}
            </div>
          ) : logEntries.length === 0 ? (
            <Card><CardContent className="py-12 text-center text-muted-foreground">{t('insurance.admin.noLogEntries')}</CardContent></Card>
          ) : (
            <div className="space-y-1.5">
              {logEntries.map((entry) => (
                <Card key={entry.id} className="p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="text-xs shrink-0">{entry.request_method}</Badge>
                        <span className="text-xs truncate font-mono">{entry.api_endpoint}</span>
                      </div>
                      {entry.error_details && (
                        <p className="text-xs text-destructive mt-0.5 truncate">{entry.error_details}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {entry.http_status && (
                        <Badge
                          variant={entry.http_status < 300 ? 'default' : 'destructive'}
                          className="text-xs"
                        >
                          {entry.http_status}
                        </Badge>
                      )}
                      <span className="text-xs text-muted-foreground">
                        {new Date(entry.request_timestamp).toLocaleString()}
                      </span>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ConnectionStep({
  icon: Icon,
  label,
  success,
  detail,
  children,
}: {
  icon: typeof KeyRound;
  label: string;
  success: boolean;
  detail: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border p-3 space-y-1">
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 text-muted-foreground shrink-0" />
        <span className="text-sm font-medium flex-1">{label}</span>
        {success ? (
          <CheckCircle2 className="h-4 w-4 text-success" />
        ) : (
          <XCircle className="h-4 w-4 text-destructive" />
        )}
      </div>
      <p className="text-xs text-muted-foreground pl-6">{detail}</p>
      {children}
    </div>
  );
}
