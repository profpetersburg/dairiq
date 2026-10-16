'use client';

import { useState, useRef, useEffect } from 'react';
import { Bot, Send, Sparkles, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { supabase } from '@/lib/supabase';
import { useFarm } from '@/lib/farm-context';
import { cn } from '@/lib/utils';

type Message = { role: 'user' | 'assistant'; text: string };

export default function AIPage() {
  const { farm } = useFarm();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (farm && messages.length === 0) {
      setMessages([{
        role: 'assistant',
        text: `Hello! I'm DairiQ AI, your farm copilot. I can answer questions about your herd, milk production, health events, breeding, and finances using your actual farm data. Try asking me something like "How many cows do I have?" or "What's my milk production today?"`,
      }]);
    }
  }, [farm]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading]);

  if (!farm) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <Bot className="h-12 w-12 text-muted-foreground mb-4" />
        <p className="text-muted-foreground">Create a farm to use the AI assistant.</p>
      </div>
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
    if (!q.trim() || loading) return;
    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    setInput('');
    setLoading(true);

    try {
      const lower = q.toLowerCase();
      let answer = '';

      if (lower.includes('how many') && (lower.includes('cow') || lower.includes('animal') || lower.includes('herd'))) {
        const { count } = await supabase.from('animals').select('*', { count: 'exact', head: true }).eq('farm_id', farm.id);
        const { data: animals } = await supabase.from('animals').select('status, pregnant').eq('farm_id', farm.id);
        const lactating = animals?.filter((a) => a.status === 'Lactating').length || 0;
        const pregnant = animals?.filter((a) => a.pregnant).length || 0;
        const sick = animals?.filter((a) => a.status === 'Sick').length || 0;
        answer = `You have **${count || 0} animals** in your herd:\n\n• ${lactating} lactating\n• ${pregnant} pregnant\n• ${sick} sick\n\n${lactating > 0 ? 'Your lactating cows are your active milk producers.' : 'No lactating cows yet — add animals and record milk to get started.'}`;
      } else if (lower.includes('milk') && (lower.includes('today') || lower.includes('production') || lower.includes('produce'))) {
        const { data: animals } = await supabase.from('animals').select('tag, name, today_milk, avg_milk').eq('farm_id', farm.id).eq('status', 'Lactating');
        const total = animals?.reduce((s, a) => s + (a.today_milk || 0), 0) || 0;
        const top = [...(animals || [])].sort((a, b) => (b.today_milk || 0) - (a.today_milk || 0)).slice(0, 3);
        answer = `Today's total milk production is **${total.toFixed(1)} litres** across your lactating herd.\n\n${top.length > 0 ? 'Top producers:\n' + top.map((a, i) => `${i + 1}. ${a.tag} (${a.name}) — ${a.today_milk?.toFixed(1)}L`).join('\n') : 'No milk recorded yet. Record milk from the Milk page to see production data here.'}`;
      } else if (lower.includes('sick') || lower.includes('health') || lower.includes('treatment') || lower.includes('withdrawal')) {
        const { data: healthEvents } = await supabase.from('health_events').select('date, event_type, description, status, withdrawal_end, animals:animals(tag, name)').eq('farm_id', farm.id).order('date', { ascending: false }).limit(10);
        const active = healthEvents?.filter((e) => e.status === 'Active') || [];
        const withdrawals = active.filter((e) => e.withdrawal_end);
        answer = active.length > 0
          ? `You have **${active.length} active health event${active.length > 1 ? 's' : ''}**:\n\n${active.map((e) => { const a = Array.isArray(e.animals) ? e.animals[0] : e.animals; return `• ${a?.tag || '—'} (${a?.name || ''}) — ${e.event_type}${e.withdrawal_end ? ` — milk withdrawal until ${e.withdrawal_end}` : ''}`; }).join('\n')}\n\n${withdrawals.length > 0 ? '**Do not sell milk** from cows with active withdrawals.' : ''}`
          : 'No active health events. All your animals are clear.';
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
        answer = `This month's financial summary:\n\n• **Income:** ${farm.currency} ${totalIncome.toLocaleString()}\n• **Expenses:** ${farm.currency} ${totalExpenses.toLocaleString()}\n• **Profit:** ${farm.currency} ${profit.toLocaleString()}\n• **Cost per litre:** ${farm.currency} ${costPerLitre.toFixed(1)}\n\n${profit >= 0 ? 'Your farm is profitable this month.' : 'Your expenses exceed income this month — review your cost categories.'}`;
      } else if (lower.includes('breed') || lower.includes('pregnan') || lower.includes('heat') || lower.includes('calving')) {
        const { data: events } = await supabase.from('breeding_events').select('date, event_type, details, animals:animals(tag, name)').eq('farm_id', farm.id).order('date', { ascending: false }).limit(10);
        const { data: animals } = await supabase.from('animals').select('tag, name, pregnant, expected_calving').eq('farm_id', farm.id).eq('pregnant', true);
        answer = events && events.length > 0
          ? `Recent breeding activity:\n\n${events.slice(0, 5).map((e) => { const a = Array.isArray(e.animals) ? e.animals[0] : e.animals; return `• ${e.date} — ${e.event_type} — ${a?.tag || ''} (${a?.name || ''})${e.details ? ` — ${e.details}` : ''}`; }).join('\n')}\n\n${animals && animals.length > 0 ? `Pregnant cows: ${animals.length}\n${animals.map((a) => `• ${a.tag} (${a.name})${a.expected_calving ? ` — due ${a.expected_calving}` : ''}`).join('\n')}` : 'No pregnant cows recorded.'}`
          : 'No breeding events recorded yet. Record heat, AI, or pregnancy checks from the Breeding page.';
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
        if (milkChange < -10) flags.push(`Milk production dropped ${Math.abs(milkChange).toFixed(0)}% this week vs last week`);
        if (feedChange < -20 && recentConsumed > 0) flags.push(`Feed consumption dropped ${Math.abs(feedChange).toFixed(0)}% — cows may be underfed`);
        if (lowItems.length > 0) flags.push(`${lowItems.length} feed item${lowItems.length > 1 ? 's' : ''} below reorder level: ${lowItems.map((f) => f.name).join(', ')}`);

        if (flags.length === 0 && recentTotal === 0 && prevTotal === 0) {
          answer = 'No milk or feed data recorded yet. Record milk production and feed consumption so I can detect feed-related production drops.';
        } else if (flags.length === 0) {
          answer = `Feed and production look healthy:\n\n• Milk this week: ${recentTotal.toFixed(1)}L (last week: ${prevTotal.toFixed(1)}L — ${milkChange >= 0 ? '+' : ''}${milkChange.toFixed(0)}%)\n• Feed consumed this week: ${recentConsumed.toFixed(1)} units (last week: ${prevConsumed.toFixed(1)} units)\n• No low-stock alerts\n\nNo feed-related production drops detected.`;
        } else {
          answer = `I detected ${flags.length} potential issue${flags.length > 1 ? 's' : ''}:\n\n${flags.map((f) => `⚠️ ${f}`).join('\n')}\n\n**Summary:**\n• Milk this week: ${recentTotal.toFixed(1)}L vs ${prevTotal.toFixed(1)}L last week\n• Feed consumed: ${recentConsumed.toFixed(1)} units vs ${prevConsumed.toFixed(1)} units last week\n\n${milkChange < -10 && feedChange < -20 ? 'The drop in both feed and milk suggests your cows may be underfed. Consider restocking and reviewing your ration plans.' : milkChange < -10 ? 'Milk is down but feed consumption is stable — the drop may be caused by health, stress, or water access issues rather than feed.' : 'Monitor the situation closely. Check the Feed page for low-stock items and adjust ration plans if needed.'}`;
        }
      } else {
        answer = `I can help you understand your farm data. Try asking about:\n\n• Your herd size and animal status\n• Milk production and top producers\n• Active health events and withdrawals\n• Monthly income, expenses, and profit\n• Breeding events and pregnant cows\n• Feed-related production drops\n\nWhat would you like to know?`;
      }

      setMessages((prev) => [...prev, { role: 'assistant', text: answer }]);
    } catch (err) {
      setMessages((prev) => [...prev, { role: 'assistant', text: 'Sorry, I had trouble fetching your farm data. Please try again.' }]);
    }
    setLoading(false);
  };

  return (
    <div className="max-w-4xl mx-auto h-[calc(100vh-8rem)] flex flex-col">
      <div className="mb-4">
        <h1 className="font-display text-2xl font-bold flex items-center gap-2">
          <Sparkles className="h-6 w-6 text-accent-foreground" />
          DairiQ AI Assistant
        </h1>
        <p className="text-sm text-muted-foreground mt-0.5">Ask questions about your farm — answers come from your actual data.</p>
      </div>

      <Card className="flex-1 flex flex-col overflow-hidden">
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.map((msg, i) => (
            <div key={i} className={cn('flex', msg.role === 'user' ? 'justify-end' : 'justify-start')}>
              {msg.role === 'assistant' && (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/20 mr-2 mt-0.5">
                  <Bot className="h-4 w-4 text-accent-foreground" />
                </div>
              )}
              <div
                className={cn(
                  'max-w-[80%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-line',
                  msg.role === 'user'
                    ? 'bg-primary text-primary-foreground rounded-br-md'
                    : 'bg-muted rounded-bl-md'
                )}
              >
                {msg.text}
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent/20">
                <Bot className="h-4 w-4 text-accent-foreground" />
              </div>
              <div className="flex gap-1">
                <span className="h-2 w-2 rounded-full bg-muted-foreground animate-pulse" />
                <span className="h-2 w-2 rounded-full bg-muted-foreground animate-pulse" style={{ animationDelay: '0.2s' }} />
                <span className="h-2 w-2 rounded-full bg-muted-foreground animate-pulse" style={{ animationDelay: '0.4s' }} />
              </div>
            </div>
          )}
        </div>

        {messages.length <= 1 && (
          <div className="px-4 pb-2 flex flex-wrap gap-2">
            {quickQuestions.map((q) => (
              <button
                key={q}
                onClick={() => handleSend(q)}
                className="rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                {q}
              </button>
            ))}
          </div>
        )}

        <div className="p-4 border-t border-border flex gap-2">
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSend()}
            placeholder="Ask about your farm..."
            disabled={loading}
          />
          <Button size="icon" onClick={() => handleSend()} disabled={loading || !input.trim()}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
      </Card>
    </div>
  );
}
