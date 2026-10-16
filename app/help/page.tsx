'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Search, ChevronDown, BookOpen, Smartphone, CreditCard, Beef, WifiOff, Bot } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

const categories = [
  { icon: BookOpen, label: 'Getting Started', items: [
    { q: 'How do I create an account?', a: 'Click "Start Free" on the homepage, enter your email and a password, and you\'ll be guided through creating your first farm. The whole process takes under 2 minutes.' },
    { q: 'How do I add my first cow?', a: 'Once you\'ve created a farm, go to the Herd page and click "Add Animal". Enter the tag number, name, breed, sex, birth date, and other details. Your first 10 animals are free.' },
    { q: 'Can I try DairiQ before paying?', a: 'Yes! Every new account gets a 14-day free trial with full access to all features. No credit card required. After the trial, choose a plan that fits your herd size.' },
  ]},
  { icon: Beef, label: 'Herd Management', items: [
    { q: 'How do I edit or delete an animal?', a: 'Go to the Herd page, find the animal in the table, and click the pencil icon to edit or the trash icon to delete. You can also click any animal to see its full profile and update details from there.' },
    { q: 'Can I track individual animal history?', a: 'Yes. Each animal has a full profile showing lactation history, health records, breeding records, weight, lineage (dam and sire), and RFID if applicable.' },
    { q: 'How do I record a status change?', a: 'Click any animal to open its detail view, then click "Update Status" to change between Lactating, Dry, Heifer, Calf, Pregnant, Sick, or Sold.' },
  ]},
  { icon: Smartphone, label: 'Offline & Sync', items: [
    { q: 'Does DairiQ work without internet?', a: 'Yes. The app is designed to work fully offline. You can add animals, record milk, log health events, and more — all without a connection. Data syncs automatically when you reconnect.' },
    { q: 'What happens if two people edit at the same time?', a: 'The most recent change is saved. If conflicts occur during sync, the system keeps the latest version and logs the change in the audit trail.' },
  ]},
  { icon: CreditCard, label: 'Billing & Payments', items: [
    { q: 'What payment methods do you accept?', a: 'We support M-Pesa and card payments (Visa/Mastercard). M-Pesa is available for Kenyan customers; card payments work internationally.' },
    { q: 'How much does DairiQ cost?', a: 'We have three plans: Starter (free for up to 10 animals), Professional (for growing herds), and Enterprise (for large operations). See our pricing page for current rates.' },
    { q: 'Can I switch plans later?', a: 'Yes, you can upgrade or downgrade at any time from Settings > Subscription. Changes take effect immediately and we prorate the difference.' },
    { q: 'What happens when my trial ends?', a: 'After your 14-day trial, you\'ll be prompted to choose a plan. If you don\'t subscribe, your data is preserved for 90 days in case you decide to return.' },
  ]},
  { icon: Bot, label: 'AI Assistant', items: [
    { q: 'What does the AI assistant do?', a: 'The AI assistant analyses your farm data and provides daily briefings: which cows need attention, production trends, health alerts, breeding recommendations, and feed stock warnings.' },
    { q: 'Is the AI always right?', a: 'The AI provides recommendations based on your data, but the farmer always makes the final decision. Think of it as a smart assistant, not an autopilot.' },
  ]},
  { icon: WifiOff, label: 'Account & Security', items: [
    { q: 'Can multiple people access the same farm?', a: 'Yes. Farm admins can invite team members from the Organisation page. Each person gets their own login with a role (admin, manager, or viewer).' },
    { q: 'Is my data secure?', a: 'Yes. All data is encrypted in transit and at rest. Access is controlled by role-based permissions, and every change is logged in an audit trail. Only people you invite can see your farm data.' },
    { q: 'How do I delete my account?', a: 'Go to Settings and click "Sign Out" to leave the app. To permanently delete your farm and all data, contact support at hello@dairiq.com.' },
  ]},
];

export default function HelpPage() {
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  const filtered = categories.map((cat) => ({
    ...cat,
    items: cat.items.filter(
      (item) =>
        item.q.toLowerCase().includes(search.toLowerCase()) ||
        item.a.toLowerCase().includes(search.toLowerCase()),
    ),
  }));

  return (
    <div className="min-h-screen bg-gradient-to-b from-background to-muted/20">
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-12 lg:py-20">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors mb-8">
          <ArrowLeft className="h-4 w-4" />
          Back to home
        </Link>

        <div className="text-center mb-10">
          <h1 className="font-display text-4xl font-bold tracking-tight sm:text-5xl text-balance">
            Help Centre
          </h1>
          <p className="mt-4 text-lg text-muted-foreground text-pretty max-w-2xl mx-auto">
            Find answers to common questions. Can't find what you're looking for? <Link href="/contact" className="text-primary hover:underline">Contact us</Link>.
          </p>
        </div>

        <div className="relative max-w-xl mx-auto mb-10">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search help articles..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-10"
          />
        </div>

        <div className="space-y-8">
          {filtered.map((cat) =>
            cat.items.length === 0 ? null : (
              <div key={cat.label}>
                <div className="flex items-center gap-2 mb-3">
                  <cat.icon className="h-5 w-5 text-primary" />
                  <h2 className="font-display text-lg font-semibold">{cat.label}</h2>
                </div>
                <div className="space-y-2">
                  {cat.items.map((item) => {
                    const id = `${cat.label}-${item.q}`;
                    const isOpen = openId === id;
                    return (
                      <Card key={id} className="overflow-hidden">
                        <button
                          onClick={() => setOpenId(isOpen ? null : id)}
                          className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-muted/50 transition-colors"
                        >
                          <span className="text-sm font-medium">{item.q}</span>
                          <ChevronDown className={cn('h-4 w-4 text-muted-foreground shrink-0 transition-transform', isOpen && 'rotate-180')} />
                        </button>
                        {isOpen && (
                          <div className="px-4 pb-4 text-sm text-muted-foreground leading-relaxed">
                            {item.a}
                          </div>
                        )}
                      </Card>
                    );
                  })}
                </div>
              </div>
            ),
          )}
        </div>

        {filtered.every((c) => c.items.length === 0) && (
          <div className="text-center py-12">
            <p className="text-muted-foreground">No results for "{search}". Try a different search or <Link href="/contact" className="text-primary hover:underline">contact us</Link>.</p>
          </div>
        )}
      </div>
    </div>
  );
}
