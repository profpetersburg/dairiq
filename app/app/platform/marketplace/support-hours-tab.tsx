'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Loader2, AlertTriangle, Clock, CheckCircle2, CalendarClock,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import { usePreferences } from '@/lib/preferences-context';
import {
  fetchSupportAvailability, setSupportHours,
  SUPPORT_DAY_KEYS,
  type SupportAvailability, type SupportOverrideMode,
} from '@/lib/support';
import { cn } from '@/lib/utils';

/**
 * When the DairiQ team is reachable. The assistant answers at any hour; these
 * settings control the human side, and the same values drive the status a
 * supplier, driver or farmer sees in their support widget.
 */
export default function MarketplaceSupportHoursPanel() {
  const { t } = usePreferences();

  const [availability, setAvailability] = useState<SupportAvailability | null>(null);
  const [start, setStart] = useState('8');
  const [end, setEnd] = useState('18');
  const [days, setDays] = useState<string[]>(['1', '2', '3', '4', '5', '6']);
  const [mode, setMode] = useState<SupportOverrideMode>('AUTO');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await fetchSupportAvailability();
      setAvailability(next);
      setStart(String(next.hours_start));
      setEnd(String(next.hours_end));
      setDays(next.days.split(',').filter(Boolean));
      setMode(next.override_mode);
      setFailed(false);
    } catch {
      setFailed(true);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const toggleDay = (day: string) => {
    setDays((current) =>
      current.includes(day)
        ? current.filter((d) => d !== day)
        : [...current, day].sort()
    );
  };

  const save = async () => {
    const startHour = Number(start);
    const endHour = Number(end);

    if (!Number.isInteger(startHour) || !Number.isInteger(endHour) ||
        startHour < 0 || endHour > 24 || startHour >= endHour) {
      toast.error(t('mp.support.hours.invalidRange'));
      return;
    }
    if (days.length === 0) {
      toast.error(t('mp.support.hours.invalidDays'));
      return;
    }

    setSaving(true);
    try {
      await setSupportHours(startHour, endHour, days.join(','), availability?.time_zone, mode);
      toast.success(t('mp.support.hours.saved'));
      await load();
    } catch {
      toast.error(t('mp.support.hours.saveFailed'));
    }
    setSaving(false);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-3">
          <div>
            <CardTitle className="text-base">{t('mp.support.hours.title')}</CardTitle>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t('mp.support.hours.subtitle')}
            </p>
          </div>
          {availability && (
            <Badge
              variant="outline"
              className={cn(
                'text-xs',
                availability.team_online
                  ? 'border-leaf-200 bg-leaf-50 text-leaf-700'
                  : 'border-gold-500/30 bg-gold-50 text-gold-700'
              )}
            >
              {availability.team_online
                ? t('mp.support.hours.currentlyOnline')
                : t('mp.support.hours.currentlyOffline')}
            </Badge>
          )}
        </CardHeader>
      </Card>

      {failed && (
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" aria-hidden />
            <p className="flex-1 text-sm text-destructive">{t('mp.support.hours.loadFailed')}</p>
            <Button size="sm" variant="outline" onClick={load}>{t('mp.retry')}</Button>
          </CardContent>
        </Card>
      )}

      {!failed && availability && (
        <>
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <CalendarClock className="h-4 w-4 text-muted-foreground" aria-hidden />
                {t('mp.support.hours.hoursTitle')}
              </CardTitle>
              <p className="text-sm text-muted-foreground">{t('mp.support.hours.hoursBody')}</p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="support-start">{t('mp.support.hours.opensAt')}</Label>
                  <Input
                    id="support-start"
                    inputMode="numeric"
                    value={start}
                    onChange={(e) => setStart(e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">{t('mp.support.hours.hourHint')}</p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="support-end">{t('mp.support.hours.closesAt')}</Label>
                  <Input
                    id="support-end"
                    inputMode="numeric"
                    value={end}
                    onChange={(e) => setEnd(e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">{t('mp.support.hours.hourHint')}</p>
                </div>
              </div>

              <div className="space-y-2">
                <Label>{t('mp.support.hours.days')}</Label>
                <div className="flex flex-wrap gap-2">
                  {SUPPORT_DAY_KEYS.map((day) => {
                    const on = days.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => toggleDay(day)}
                        aria-pressed={on}
                        className={cn(
                          'rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                          on
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border text-muted-foreground hover:bg-muted'
                        )}
                      >
                        {t(`mp.support.hours.day.${day}`)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>{t('mp.support.hours.mode')}</Label>
                <Select value={mode} onValueChange={(v) => setMode(v as SupportOverrideMode)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="AUTO">{t('mp.support.hours.modeAuto')}</SelectItem>
                    <SelectItem value="ONLINE">{t('mp.support.hours.modeOnline')}</SelectItem>
                    <SelectItem value="OFFLINE">{t('mp.support.hours.modeOffline')}</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">{t('mp.support.hours.modeHint')}</p>
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Clock className="h-3 w-3" aria-hidden />
                  {t('mp.support.hours.timeZone', { zone: availability.time_zone })}
                </p>
                <Button onClick={save} disabled={saving}>
                  {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
                  {t('mp.support.hours.save')}
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card className="border-brand-200 bg-brand-50">
            <CardContent className="flex items-start gap-3 p-4">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" aria-hidden />
              <div className="min-w-0 text-sm text-brand-900">
                <p className="font-medium">{t('mp.support.hours.assistantTitle')}</p>
                <p className="mt-0.5">{t('mp.support.hours.assistantBody')}</p>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
