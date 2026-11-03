'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft, RefreshCw, Search, Filter, Clock, CheckCircle2,
  XCircle, Loader2, Activity, AlertTriangle, Zap, Eye,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { ScrollArea } from '@/components/ui/scroll-area';
import { supabase } from '@/lib/supabase';
import { useFarm } from '@/lib/farm-context';
import { usePreferences } from '@/lib/preferences-context';
import { toast } from 'sonner';
import Link from 'next/link';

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

type LogStats = {
  total_requests: number;
  successful: number;
  failed: number;
  avg_response_ms: number | null;
  last_request: string | null;
};

export default function IntegrationLogsPage() {
  const { isInsuranceAdmin } = useFarm();
  const { t } = usePreferences();

  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [stats, setStats] = useState<LogStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [methodFilter, setMethodFilter] = useState<string>('all');
  const [endpointSearch, setEndpointSearch] = useState('');
  const [timeFilter, setTimeFilter] = useState<string>('24h');

  const [selected, setSelected] = useState<LogEntry | null>(null);

  const sinceDate = useMemo(() => {
    const now = new Date();
    switch (timeFilter) {
      case '1h': return new Date(now.getTime() - 60 * 60 * 1000).toISOString();
      case '24h': return new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
      case '7d': return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
      case 'all': return null;
      default: return new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    }
  }, [timeFilter]);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true); else setLoading(true);

    const params: Record<string, unknown> = { p_limit: 200 };
    if (statusFilter !== 'all') params.p_status = statusFilter;
    if (methodFilter !== 'all') params.p_method = methodFilter;
    if (endpointSearch.trim()) params.p_endpoint_contains = endpointSearch.trim();
    if (sinceDate) params.p_since = sinceDate;

    const [logRes, statsRes] = await Promise.all([
      supabase.rpc('admin_integration_log_filtered', params),
      supabase.rpc('admin_integration_log_stats'),
    ]);

    if (logRes.error) {
      toast.error(logRes.error.message);
    } else {
      setEntries((logRes.data || []) as LogEntry[]);
    }

    if (statsRes.data) {
      const d = Array.isArray(statsRes.data) ? statsRes.data[0] : statsRes.data;
      setStats(d as LogStats);
    }

    if (isRefresh) setRefreshing(false); else setLoading(false);
  }, [statusFilter, methodFilter, endpointSearch, sinceDate]);

  useEffect(() => {
    if (isInsuranceAdmin) load();
  }, [isInsuranceAdmin, load]);

  if (!isInsuranceAdmin) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <AlertTriangle className="h-12 w-12 text-muted-foreground mb-4" />
        <p className="text-muted-foreground">{t('platform.accessRestricted')}</p>
      </div>
    );
  }

  const successRate = stats && stats.total_requests > 0
    ? Math.round((stats.successful / stats.total_requests) * 100)
    : null;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button asChild variant="ghost" size="icon">
            <Link href="/app/platform/insurance"><ArrowLeft className="h-4 w-4" /></Link>
          </Button>
          <div>
            <h1 className="font-display text-2xl font-bold">{t('insurance.logs.title')}</h1>
            <p className="text-sm text-muted-foreground mt-0.5">{t('insurance.logs.subtitle')}</p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={() => load(true)} disabled={refreshing}>
          {refreshing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
          {t('insurance.logs.refresh')}
        </Button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <StatTile
          icon={Activity}
          label={t('insurance.logs.totalRequests')}
          value={stats?.total_requests?.toLocaleString() ?? '0'}
          tone="text-primary"
        />
        <StatTile
          icon={CheckCircle2}
          label={t('insurance.logs.successful')}
          value={stats?.successful?.toLocaleString() ?? '0'}
          tone="text-success"
        />
        <StatTile
          icon={XCircle}
          label={t('insurance.logs.failed')}
          value={stats?.failed?.toLocaleString() ?? '0'}
          tone="text-destructive"
        />
        <StatTile
          icon={Zap}
          label={t('insurance.logs.avgResponse')}
          value={stats?.avg_response_ms ? `${stats.avg_response_ms}ms` : '—'}
          tone="text-muted-foreground"
        />
        <StatTile
          icon={Clock}
          label={t('insurance.logs.lastRequest')}
          value={stats?.last_request ? new Date(stats.last_request).toLocaleTimeString() : '—'}
          tone="text-muted-foreground"
        />
      </div>

      {successRate !== null && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">{t('insurance.logs.successRate')}</span>
          <Badge variant={successRate >= 90 ? 'default' : successRate >= 50 ? 'secondary' : 'destructive'}>
            {successRate}%
          </Badge>
        </div>
      )}

      {/* Filters */}
      <Card>
        <CardContent className="pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Filter className="h-4 w-4" />
            </div>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-[140px]">
                <SelectValue placeholder={t('insurance.logs.filterStatus')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('insurance.logs.allStatuses')}</SelectItem>
                <SelectItem value="COMPLETED">{t('insurance.logs.completed')}</SelectItem>
                <SelectItem value="FAILED">{t('insurance.logs.failed')}</SelectItem>
              </SelectContent>
            </Select>

            <Select value={methodFilter} onValueChange={setMethodFilter}>
              <SelectTrigger className="w-[120px]">
                <SelectValue placeholder={t('insurance.logs.filterMethod')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('insurance.logs.allMethods')}</SelectItem>
                <SelectItem value="GET">GET</SelectItem>
                <SelectItem value="POST">POST</SelectItem>
                <SelectItem value="PUT">PUT</SelectItem>
                <SelectItem value="DELETE">DELETE</SelectItem>
              </SelectContent>
            </Select>

            <Select value={timeFilter} onValueChange={setTimeFilter}>
              <SelectTrigger className="w-[120px]">
                <SelectValue placeholder={t('insurance.logs.timeRange')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1h">{t('insurance.logs.lastHour')}</SelectItem>
                <SelectItem value="24h">{t('insurance.logs.last24h')}</SelectItem>
                <SelectItem value="7d">{t('insurance.logs.last7d')}</SelectItem>
                <SelectItem value="all">{t('insurance.logs.allTime')}</SelectItem>
              </SelectContent>
            </Select>

            <div className="relative flex-1 min-w-[180px]">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder={t('insurance.logs.searchEndpoint')}
                value={endpointSearch}
                onChange={(e) => setEndpointSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && load()}
                className="pl-8"
              />
            </div>

            <Button variant="outline" size="sm" onClick={() => load()}>
              <Search className="h-4 w-4 mr-1" />
              {t('insurance.logs.apply')}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Log table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('insurance.logs.requests')}</CardTitle>
          <CardDescription>
            {loading ? t('insurance.logs.loading') : `${entries.length} ${t('insurance.logs.entriesShown')}`}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="space-y-2 p-4">
              {[...Array(6)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
            </div>
          ) : entries.length === 0 ? (
            <div className="py-16 text-center text-muted-foreground">
              {t('insurance.logs.noEntries')}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="px-4 py-2 font-medium">{t('insurance.logs.colTime')}</th>
                    <th className="px-4 py-2 font-medium">{t('insurance.logs.colEndpoint')}</th>
                    <th className="px-4 py-2 font-medium">{t('insurance.logs.colMethod')}</th>
                    <th className="px-4 py-2 font-medium">{t('insurance.logs.colHttp')}</th>
                    <th className="px-4 py-2 font-medium">{t('insurance.logs.colStatus')}</th>
                    <th className="px-4 py-2 font-medium">{t('insurance.logs.colTime')}</th>
                    <th className="px-4 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => (
                    <tr
                      key={entry.id}
                      className="border-b last:border-0 hover:bg-muted/50 cursor-pointer transition-colors"
                      onClick={() => setSelected(entry)}
                    >
                      <td className="px-4 py-2.5 whitespace-nowrap text-xs text-muted-foreground">
                        {new Date(entry.request_timestamp).toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="font-mono text-xs truncate block max-w-[260px]">
                          {entry.api_endpoint}
                        </span>
                        {entry.error_details && (
                          <span className="text-xs text-destructive truncate block max-w-[260px] mt-0.5">
                            {entry.error_details}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge variant="outline" className="text-xs">{entry.request_method}</Badge>
                      </td>
                      <td className="px-4 py-2.5">
                        {entry.http_status ? (
                          <Badge
                            variant={entry.http_status < 300 ? 'default' : 'destructive'}
                            className="text-xs"
                          >
                            {entry.http_status}
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusBadge status={entry.processing_status} />
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap text-xs text-muted-foreground">
                        {entry.response_time_ms != null ? `${entry.response_time_ms}ms` : '—'}
                      </td>
                      <td className="px-4 py-2.5">
                        <Eye className="h-4 w-4 text-muted-foreground" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Detail drawer */}
      <Sheet open={!!selected} onOpenChange={(open) => !open && setSelected(null)}>
        <SheetContent className="sm:max-w-md overflow-y-auto">
          {selected && (
            <>
              <SheetHeader>
                <SheetTitle className="font-mono text-sm break-all">
                  {selected.api_endpoint}
                </SheetTitle>
                <SheetDescription>
                  {t('insurance.logs.detailTitle')}
                </SheetDescription>
              </SheetHeader>

              <div className="mt-4 space-y-4">
                <DetailRow label={t('insurance.logs.colMethod')} value={selected.request_method} />
                <DetailRow
                  label={t('insurance.logs.colHttp')}
                  value={selected.http_status?.toString() ?? '—'}
                  badge={selected.http_status != null ? selected.http_status < 300 : null}
                />
                <DetailRow label={t('insurance.logs.colStatus')} value={selected.processing_status} />
                <DetailRow
                  label={t('insurance.logs.colTime')}
                  value={new Date(selected.request_timestamp).toLocaleString()}
                />
                <DetailRow
                  label={t('insurance.logs.responseTime')}
                  value={selected.response_time_ms != null ? `${selected.response_time_ms}ms` : '—'}
                />
                <DetailRow label={t('insurance.logs.retryCount')} value={selected.retry_count.toString()} />
                {selected.modela_order_id && (
                  <DetailRow label={t('insurance.logs.modelaOrder')} value={selected.modela_order_id} mono />
                )}
                {selected.application_id && (
                  <DetailRow label={t('insurance.logs.applicationId')} value={selected.application_id} mono />
                )}

                {selected.error_details && (
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-muted-foreground">{t('insurance.logs.errorDetails')}</p>
                    <pre className="text-xs bg-destructive/5 border border-destructive/20 rounded-lg p-3 whitespace-pre-wrap break-all text-destructive">
                      {selected.error_details}
                    </pre>
                  </div>
                )}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function StatTile({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: typeof Activity;
  label: string;
  value: string;
  tone: string;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2">
        <Icon className={`h-4 w-4 ${tone}`} />
        <p className="text-xs font-medium text-muted-foreground truncate">{label}</p>
      </div>
      <p className="mt-1 font-display text-xl font-bold">{value}</p>
    </Card>
  );
}

function StatusBadge({ status }: { status: string }) {
  if (status === 'COMPLETED') {
    return <Badge className="text-xs bg-success/10 text-success border-success/20">Completed</Badge>;
  }
  if (status === 'FAILED') {
    return <Badge variant="destructive" className="text-xs">Failed</Badge>;
  }
  return <Badge variant="secondary" className="text-xs">{status}</Badge>;
}

function DetailRow({
  label,
  value,
  mono,
  badge,
}: {
  label: string;
  value: string;
  mono?: boolean;
  badge?: boolean | null;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {badge != null ? (
        <Badge variant={badge ? 'default' : 'destructive'} className="text-xs">{value}</Badge>
      ) : (
        <span className={`text-sm ${mono ? 'font-mono' : ''} truncate max-w-[220px]`}>{value}</span>
      )}
    </div>
  );
}
