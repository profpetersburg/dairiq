'use client';
import { useFeatureAvailability } from '@/lib/feature-availability';

import { useState, useRef, useEffect } from 'react';
import { Bot, Send, Sparkles, Loader2, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { supabase } from '@/lib/supabase';
import { useFarm } from '@/lib/farm-context';
import { usePreferences } from '@/lib/preferences-context';
import { cn } from '@/lib/utils';
import { consumeSubscriptionEntitlement } from '@/lib/subscription-entitlements';

type Message = { role: 'user' | 'assistant'; text: string };

const quickQuestionKeys: Record<string, string> = {
  'How many cows do I have?': 'ai.quick.herd',
  "What's my milk production today?": 'ai.quick.milk',
  'Which cows are sick?': 'ai.quick.sick',
  'What are my recent expenses?': 'ai.quick.expenses',
  'Is feed affecting my milk production?': 'ai.quick.feed',
};

export default function AIPage() {
  const { t } = usePreferences();
  const { farm } = useFarm();
  const aiAvailable = useFeatureAvailability('ai_assistant');
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (farm && messages.length === 0) {
      setMessages([{
        role: 'assistant',
        text: t('ai.welcome'),
      }]);
    }
  }, [farm]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading]);

  if (!aiAvailable) return <EmptyState icon={Bot} title="AI Assistant is temporarily unavailable" bordered={false} />;
  if (!farm) {
    return (
      <EmptyState icon={Bot} title={t('ai.noFarm')} bordered={false} className="py-20" />
    );
  }

  const quickQuestions = [
    'How many cows do I have?',
    "What's my milk production today?",
    'Which cows are sick?',
    'What are my recent expenses?',
    'Is feed affecting my milk production?',
  ];

  const handleSend = async (text?: string) => {
    const q = text || input;
    if (!aiAvailable || !q.trim() || loading) return;
    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    setInput('');
    setLoading(true);

    try {
      if (!farm.org_id) {
        throw new Error('This farm is not linked to a subscription organisation.');
      }

      const quota = await consumeSubscriptionEntitlement(farm.org_id, 'ai_assistant');
      if (!quota.allowed) {
        setMessages((prev) => [...prev, {
          role: 'assistant',
          text: quota.reason || 'Your plan does not include further AI assistant requests. Open Settings > Subscription to review available plans.',
        }]);
        setLoading(false);
        return;
      }

      const lower = q.toLowerCase();
      let answer = '';

      if (lower.includes('how many') && (lower.includes('cow') || lower.includes('animal') || lower.includes('herd'))) {
        const { count } = await supabase.from('animals').select('*', { count: 'exact', head: true }).eq('farm_id', farm.id);
        const { data: animals } = await supabase.from('animals').select('status, pregnant').eq('farm_id', farm.id);
        const lactating = animals?.filter((a) => a.status === 'Lactating').length || 0;
        const pregnant = animals?.filter((a) => a.pregnant).length || 0;
        const sick = animals?.filter((a) => a.status === 'Sick').length || 0;
        answer = t('ai.answer.herdCount', {
          count: count || 0,
          lactating,
          pregnant,
          sick,
          note: lactating > 0 ? t('ai.answer.herdNoteActive') : t('ai.answer.herdNoteNone'),
        });
      } else if (lower.includes('milk') && (lower.includes('today') || lower.includes('production') || lower.includes('produce'))) {
        const { data: animals } = await supabase.from('animals').select('tag, name, today_milk, avg_milk').eq('farm_id', farm.id).eq('status', 'Lactating');
        const total = animals?.reduce((s, a) => s + (a.today_milk || 0), 0) || 0;
        const top = [...(animals || [])].sort((a, b) => (b.today_milk || 0) - (a.today_milk || 0)).slice(0, 3);
        answer = t('ai.answer.milkTotal', {
          total: total.toFixed(1),
          detail: top.length > 0
            ? t('ai.answer.milkTop', { list: top.map((a, i) => `${i + 1}. ${a.tag} (${a.name}) — ${a.today_milk?.toFixed(1)}L`).join('\n') })
            : t('ai.answer.milkNone'),
        });
      } else if (
        lower.includes('clinical') || lower.includes('health summary') ||
        lower.includes('health pattern') || lower.includes('recurring') ||
        lower.includes('health trend') || lower.includes('vet summary')
      ) {
        // Evidence-led herd health summary. This is decision support, not an
        // automated diagnosis or treatment recommendation.
        const now = new Date();
        const today = now.toISOString().slice(0, 10);
        const since = new Date(now.getTime() - 90 * 86400000).toISOString();
        const [diagnosesResult, withdrawalsResult, followupsResult] = await Promise.all([
          supabase.from('animal_diagnoses')
            .select('animal_id, diagnosis, severity, diagnosed_at, animals:animals(tag, name)')
            .eq('farm_id', farm.id)
            .gte('diagnosed_at', since)
            .order('diagnosed_at', { ascending: false })
            .limit(200),
          supabase.from('animal_withdrawal_periods')
            .select('animal_id, withdrawal_type, starts_on, ends_on, animals:animals(tag, name)')
            .eq('farm_id', farm.id)
            .lte('starts_on', today)
            .gte('ends_on', today)
            .order('ends_on', { ascending: true })
            .limit(100),
          supabase.from('animal_health_followups')
            .select('animal_id, followup_type, due_date, status, instructions, animals:animals(tag, name)')
            .eq('farm_id', farm.id)
            .eq('status', 'PENDING')
            .lt('due_date', today)
            .order('due_date', { ascending: true })
            .limit(100),
        ]);

        if (diagnosesResult.error || withdrawalsResult.error || followupsResult.error) {
          throw new Error('Unable to retrieve the full veterinary health summary');
        }

        const diagnoses = diagnosesResult.data || [];
        const withdrawals = withdrawalsResult.data || [];
        const overdue = followupsResult.data || [];
        const diagnosisCounts = new Map<string, number>();
        const animalDiagnosisCounts = new Map<string, number>();
        for (const row of diagnoses) {
          const label = String(row.diagnosis || 'Unspecified').trim();
          diagnosisCounts.set(label, (diagnosisCounts.get(label) || 0) + 1);
          const key = row.animal_id + ':' + label.toLowerCase();
          animalDiagnosisCounts.set(key, (animalDiagnosisCounts.get(key) || 0) + 1);
        }
        const commonDiagnoses = Array.from(diagnosisCounts.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5);
        const repeatCases = Array.from(animalDiagnosisCounts.entries()).filter(([, count]) => count > 1);
        const animalLabel = (row: { animals?: unknown }) => {
          const animal = Array.isArray(row.animals) ? row.animals[0] : row.animals;
          const record = animal as { tag?: string; name?: string } | null;
          return record?.tag || record?.name || 'Unidentified animal';
        };

        const sections = [
          'Herd health summary — last 90 days',
          `Recorded diagnoses: ${diagnoses.length}`,
          commonDiagnoses.length
            ? `Most frequently recorded: ${commonDiagnoses.map(([name, count]) => `${name} (${count})`).join('; ')}`
            : 'No diagnosis records were found in this period.',
          `Repeated animal/diagnosis combinations: ${repeatCases.length}`,
          repeatCases.length
            ? 'These records may merit review: ' + repeatCases.slice(0, 5).map(([key, count]) => {
                const diagnosis = key.split(':').slice(1).join(':');
                const row = diagnoses.find((item) => item.animal_id + ':' + String(item.diagnosis || '').trim().toLowerCase() === key);
                return `${animalLabel(row || {})} — ${diagnosis} (${count} records)`;
              }).join('; ')
            : 'No repeated animal/diagnosis combinations were identified.',
          `Animals currently within a recorded withdrawal period: ${withdrawals.length}`,
          withdrawals.length
            ? withdrawals.slice(0, 10).map((row) => `${animalLabel(row)} — ${row.withdrawal_type} until ${row.ends_on}`).join('; ')
            : 'No current milk or meat withdrawal periods were found.',
          `Overdue follow-ups: ${overdue.length}`,
          overdue.length
            ? overdue.slice(0, 10).map((row) => `${animalLabel(row)} — ${row.followup_type}, due ${row.due_date}`).join('; ')
            : 'No overdue follow-ups were found.',
          'This is a summary of recorded farm data, not a veterinary diagnosis. It may be incomplete if records have not been entered or synced. Review repeated cases, overdue follow-ups and withdrawal restrictions with your appointed veterinarian before making clinical or food-safety decisions.',
        ];
        answer = sections.join('\\n\\n');
      } else if (lower.includes('sick') || lower.includes('health') || lower.includes('treatment') || lower.includes('withdrawal')) {
        const { data: healthEvents } = await supabase.from('health_events').select('date, event_type, description, status, withdrawal_end, animals:animals(tag, name)').eq('farm_id', farm.id).order('date', { ascending: false }).limit(10);
        const active = healthEvents?.filter((e) => e.status === 'Active') || [];
        const withdrawals = active.filter((e) => e.withdrawal_end);
        answer = active.length > 0
          ? t('ai.answer.healthActive', {
              count: active.length,
              plural: active.length > 1 ? 's' : '',
              list: active.map((e) => { const a = Array.isArray(e.animals) ? e.animals[0] : e.animals; return `• ${a?.tag || '—'} (${a?.name || ''}) — ${e.event_type}${e.withdrawal_end ? t('ai.answer.healthItemWithdrawal', { date: e.withdrawal_end }) : ''}`; }).join('\n'),
              warning: withdrawals.length > 0 ? t('ai.answer.healthWithdrawalWarning') : '',
            })
          : t('ai.answer.healthNone');
      } else if (lower.includes('expense') || lower.includes('finance') || lower.includes('cost') || lower.includes('profit') || lower.includes('income') || lower.includes('revenue')) {
        const now = new Date();
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
        const { data: expenses } = await supabase.from('expenses').select('amount, category').eq('farm_id', farm.id).gte('date', monthStart);
        const { data: sales } = await supabase.from('milk_sales').select('total, litres').eq('farm_id', farm.id).gte('date', monthStart);
        const totalExpenses = expenses?.reduce((s, e) => s + e.amount, 0) || 0;
        const totalIncome = sales?.reduce((s, sale) => s + sale.total, 0) || 0;
        const profit = totalIncome - totalExpenses;
        const litresSold = sales?.reduce((s, sale) => s + sale.litres, 0) || 0;
        const costPerLitre = litresSold > 0 ? totalExpenses / litresSold : 0;
        answer = t('ai.answer.finance', {
          currency: farm.currency,
          income: totalIncome.toLocaleString(),
          expenses: totalExpenses.toLocaleString(),
          profit: profit.toLocaleString(),
          costPerLitre: costPerLitre.toFixed(1),
          note: profit >= 0 ? t('ai.answer.financeProfit') : t('ai.answer.financeLoss'),
        });
      } else if (lower.includes('breed') || lower.includes('pregnan') || lower.includes('heat') || lower.includes('calving')) {
        const { data: events } = await supabase.from('breeding_events').select('date, event_type, details, animals:animals(tag, name)').eq('farm_id', farm.id).order('date', { ascending: false }).limit(10);
        const { data: animals } = await supabase.from('animals').select('tag, name, pregnant, expected_calving').eq('farm_id', farm.id).eq('pregnant', true);
        answer = events && events.length > 0
          ? t('ai.answer.breedingRecent', {
              list: events.slice(0, 5).map((e) => { const a = Array.isArray(e.animals) ? e.animals[0] : e.animals; return `• ${e.date} — ${e.event_type} — ${a?.tag || ''} (${a?.name || ''})${e.details ? ` — ${e.details}` : ''}`; }).join('\n'),
              pregnant: animals && animals.length > 0
                ? t('ai.answer.breedingPregnant', { count: animals.length, list: animals.map((a) => `• ${a.tag} (${a.name})${a.expected_calving ? t('ai.answer.breedingDue', { date: a.expected_calving }) : ''}`).join('\n') })
                : t('ai.answer.breedingNoPregnant'),
            })
          : t('ai.answer.breedingNone');
      } else if (lower.includes('feed') && (lower.includes('production') || lower.includes('affect') || lower.includes('drop') || lower.includes('impact'))) {
        // AI: flag feed-related production drops by comparing recent milk output with feed consumption trends
        const now = new Date();
        now.setHours(0, 0, 0, 0);
        const todayStr = now.toISOString().slice(0, 10);
        const weekAgoStr = new Date(now.getTime() - 7 * 86400000).toISOString().slice(0, 10);
        const twoWeeksAgoStr = new Date(now.getTime() - 14 * 86400000).toISOString().slice(0, 10);

        const [recentMilk, prevMilk, recentFeed, prevFeed, lowStock] = await Promise.all([
          supabase.from('milk_records').select('litres').eq('farm_id', farm.id).gte('date', weekAgoStr),
          supabase.from('milk_records').select('litres').eq('farm_id', farm.id).gte('date', twoWeeksAgoStr).lt('date', weekAgoStr),
          supabase.from('feed_transactions').select('quantity, type').eq('farm_id', farm.id).gte('date', weekAgoStr),
          supabase.from('feed_transactions').select('quantity, type').eq('farm_id', farm.id).gte('date', twoWeeksAgoStr).lt('date', weekAgoStr),
          supabase.from('feed_inventory').select('name, current_stock, reorder_level, unit').eq('farm_id', farm.id),
        ]);

        const recentTotal = (recentMilk.data || []).reduce((s, r) => s + (Number(r.litres) || 0), 0);
        const prevTotal = (prevMilk.data || []).reduce((s, r) => s + (Number(r.litres) || 0), 0);
        const recentConsumed = (recentFeed.data || []).filter((t) => t.type === 'CONSUME').reduce((s, t) => s + (Number(t.quantity) || 0), 0);
        const prevConsumed = (prevFeed.data || []).filter((t) => t.type === 'CONSUME').reduce((s, t) => s + (Number(t.quantity) || 0), 0);
        const lowItems = (lowStock.data || []).filter((f) => f.reorder_level > 0 && Number(f.current_stock) <= Number(f.reorder_level));

        const milkChange = prevTotal > 0 ? ((recentTotal - prevTotal) / prevTotal) * 100 : 0;
        const feedChange = prevConsumed > 0 ? ((recentConsumed - prevConsumed) / prevConsumed) * 100 : 0;

        const flags: string[] = [];
        if (milkChange < -10) flags.push(t('ai.flag.milkDrop', { percent: Math.abs(milkChange).toFixed(0) }));
        if (feedChange < -20 && recentConsumed > 0) flags.push(t('ai.flag.feedDrop', { percent: Math.abs(feedChange).toFixed(0) }));
        if (lowItems.length > 0) flags.push(t('ai.flag.lowStock', { count: lowItems.length, plural: lowItems.length > 1 ? 's' : '', items: lowItems.map((f) => f.name).join(', ') }));

        if (flags.length === 0 && recentTotal === 0 && prevTotal === 0) {
          answer = t('ai.answer.feedNoData');
        } else if (flags.length === 0) {
          answer = t('ai.answer.feedHealthy', {
            recent: recentTotal.toFixed(1),
            prev: prevTotal.toFixed(1),
            sign: milkChange >= 0 ? '+' : '',
            change: milkChange.toFixed(0),
            consumed: recentConsumed.toFixed(1),
            prevConsumed: prevConsumed.toFixed(1),
          });
        } else {
          answer = t('ai.answer.feedIssues', {
            count: flags.length,
            plural: flags.length > 1 ? 's' : '',
            flags: flags.map((f) => `• ${f}`).join('\n'),
            recent: recentTotal.toFixed(1),
            prev: prevTotal.toFixed(1),
            consumed: recentConsumed.toFixed(1),
            prevConsumed: prevConsumed.toFixed(1),
            advice: milkChange < -10 && feedChange < -20 ? t('ai.advice.both') : milkChange < -10 ? t('ai.advice.milkOnly') : t('ai.advice.monitor'),
          });
        }
      } else {
        answer = t('ai.answer.fallback');
      }

      setMessages((prev) => [...prev, { role: 'assistant', text: answer }]);
    } catch (err) {
      setMessages((prev) => [...prev, { role: 'assistant', text: t('ai.error') }]);
    }
    setLoading(false);
  };

  return (
    <div className="max-w-4xl mx-auto h-[calc(100vh-8rem)] flex flex-col">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-bold tracking-tight">
            <span className="flex h-9 w-9 items-center justify-center rounded-tile bg-gold-50">
              <Sparkles className="h-5 w-5 text-gold-700" aria-hidden />
            </span>
            {t('ai.title')}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('ai.subtitle')}</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-leaf-200 bg-leaf-50 px-2.5 py-1 text-xs font-medium text-leaf-700">
          <Lock className="h-3.5 w-3.5" aria-hidden />
          {farm.name}
        </span>
      </div>

      <Card variant="elevated" className="flex-1 flex flex-col overflow-hidden">
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3" role="log" aria-live="polite">
          {messages.map((msg, i) => (
            <div key={i} className={cn('flex', msg.role === 'user' ? 'justify-end' : 'justify-start')}>
              {msg.role === 'assistant' && (
                <div className="mr-2 mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-tile bg-gold-50">
                  <Bot className="h-4 w-4 text-gold-700" aria-hidden />
                </div>
              )}
              <div
                className={cn(
                  'max-w-[80%] rounded-panel px-4 py-2.5 text-sm whitespace-pre-line',
                  msg.role === 'user'
                    ? 'bg-brand-600 text-white rounded-br-md'
                    : 'bg-muted text-foreground rounded-bl-md'
                )}
              >
                {msg.text}
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <div className="flex h-8 w-8 items-center justify-center rounded-tile bg-gold-50">
                <Bot className="h-4 w-4 text-gold-700" aria-hidden />
              </div>
              <div className="flex gap-1" aria-label={t('ai.title')}>
                <span className="h-2 w-2 rounded-full bg-muted-foreground animate-pulse" />
                <span className="h-2 w-2 rounded-full bg-muted-foreground animate-pulse" style={{ animationDelay: '0.2s' }} />
                <span className="h-2 w-2 rounded-full bg-muted-foreground animate-pulse" style={{ animationDelay: '0.4s' }} />
              </div>
            </div>
          )}
        </div>

        {messages.length <= 1 && (
          <div className="flex flex-wrap gap-2 px-4 pb-2">
            {quickQuestions.map((q) => (
              <button
                key={q}
                onClick={() => handleSend(q)}
                className="min-h-touch rounded-full border border-border bg-card px-3.5 text-xs font-medium text-muted-foreground transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700"
              >
                {t(quickQuestionKeys[q], q)}
              </button>
            ))}
          </div>
        )}

        <div className="p-4 border-t border-border flex gap-2">
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSend()}
            placeholder={t('ai.placeholder')}
            aria-label={t('ai.placeholder')}
            disabled={loading}
          />
          <Button size="icon" onClick={() => handleSend()} disabled={loading || !input.trim()} aria-label={t('ai.placeholder')}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
          </Button>
        </div>
      </Card>
    </div>
  );
}
