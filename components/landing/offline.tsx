'use client';

import { WifiOff, Cloud, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import { Card } from '@/components/ui/card';

export function OfflineSection() {
  return (
    <section id="offline" className="relative overflow-hidden bg-muted/30 py-20 lg:py-28">
      <div className="absolute inset-0 bg-dot-fade opacity-40" />
      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid items-center gap-12 lg:grid-cols-2">
          <div>
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-4 py-1.5 text-sm font-medium text-primary">
              <WifiOff className="h-4 w-4" />
              Offline-first
            </div>
            <h2 className="font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl">
              No signal? No problem.
            </h2>
            <p className="mt-4 text-lg text-muted-foreground text-pretty">
              Farm workers can record milk, health, breeding, feeding, tasks, expenses, and inventory
              with no internet connection. Everything syncs automatically when you're back online —
              with conflict detection if two people edited the same record.
            </p>
            <p className="mt-4 text-lg text-muted-foreground text-pretty">
              No farm record ever disappears because connectivity was lost.
            </p>

            <div className="mt-8 grid gap-4 sm:grid-cols-2">
              <OfflineFeature icon={Smartphone} title="Local saves in <1s" detail="Quick-entry on mobile, even offline" />
              <OfflineFeature icon={RefreshCw} title="Auto-sync" detail="Conflicts detected and resolved" />
              <OfflineFeature icon={ShieldCheck} title="Full audit trail" detail="Every change logged with user & device" />
              <OfflineFeature icon={Cloud} title="Cloud backup" detail="Encrypted, automatic, recoverable" />
            </div>
          </div>

          <div className="relative">
            <div className="pointer-events-none absolute -inset-4 rounded-[2rem] bg-gradient-to-br from-primary/15 via-transparent to-accent/10 blur-2xl" />
            <Card className="relative p-6 shadow-float">
              <div className="mb-6 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                    <WifiOff className="h-4 w-4" />
                  </div>
                  <span className="font-semibold text-sm">Sync Status</span>
                </div>
                <span className="flex items-center gap-1.5 text-xs font-medium text-success">
                  <span className="h-2 w-2 rounded-full bg-success animate-pulse" />
                  All synced
                </span>
              </div>

              <div className="space-y-3">
                <SyncItem title="Milk recording — 7:42 AM" status="synced" detail="Cow A104: 24.2L" />
                <SyncItem title="Health event — 7:58 AM" status="synced" detail="A125: Mastitis treatment" />
                <SyncItem title="Breeding — 8:15 AM" status="synced" detail="A112: AI performed" />
                <SyncItem title="Feed consumption — 8:30 AM" status="syncing" detail="Milking herd: 340kg dairy meal" />
                <SyncItem title="Expense — 8:45 AM" status="pending" detail="Fuel: KSh 3,500" />
              </div>

              <div className="mt-6 border-t border-border pt-4">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>12 records queued</span>
                  <span>3 syncing · 2 pending</span>
                </div>
                <div className="mt-2 h-2 rounded-full bg-muted overflow-hidden">
                  <div className="h-full rounded-full bg-primary" style={{ width: '83%' }} />
                </div>
              </div>
            </Card>
          </div>
        </div>
      </div>
    </section>
  );
}

function OfflineFeature({ icon: Icon, title, detail }: { icon: React.ElementType; title: string; detail: string }) {
  return (
    <div className="flex items-start gap-3">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="h-4 w-4" />
      </div>
      <div>
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-xs text-muted-foreground mt-0.5">{detail}</p>
      </div>
    </div>
  );
}

function SyncItem({ title, status, detail }: { title: string; status: 'synced' | 'syncing' | 'pending'; detail: string }) {
  const statusConfig = {
    synced: { color: 'text-success', bg: 'bg-success/10', label: 'Synced' },
    syncing: { color: 'text-primary', bg: 'bg-primary/10', label: 'Syncing...' },
    pending: { color: 'text-muted-foreground', bg: 'bg-muted', label: 'Pending' },
  };
  const cfg = statusConfig[status];
  return (
    <div className="flex items-center justify-between rounded-lg border border-border p-3">
      <div>
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-muted-foreground mt-0.5">{detail}</p>
      </div>
      <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${cfg.bg} ${cfg.color}`}>
        {cfg.label}
      </span>
    </div>
  );
}
