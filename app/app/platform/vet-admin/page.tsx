'use client';

import Link from 'next/link';
import { ArrowLeft, Building2, ClipboardCheck, CreditCard, ShieldAlert, Stethoscope, Wallet } from 'lucide-react';
import { useFarm } from '@/lib/farm-context';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

const sections = [
  {
    title: 'Billing & pricing',
    description: 'Configure individual-vet and clinic subscription prices, consultation commission, grace periods and payout processing fees.',
    href: '/app/vet/admin/billing',
    icon: CreditCard,
  },
  {
    title: 'Vet applications',
    description: 'Review professional applications, credentials and verification decisions.',
    href: '/app/platform/vet-verification',
    icon: ClipboardCheck,
  },
  {
    title: 'Clinic management',
    description: 'Review and manage veterinary clinic registrations and approvals.',
    href: '/app/vet/admin/clinics',
    icon: Building2,
  },
  {
    title: 'Payout management',
    description: 'Review vet payout requests and access payout reconciliation.',
    href: '/app/vet/admin/payout-requests',
    icon: Wallet,
  },
];

export default function VetAdminPage() {
  const { isSuperAdmin, isSystemAdmin } = useFarm();
  const authorised = isSuperAdmin || isSystemAdmin;

  if (!authorised) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center justify-center py-20 text-center">
        <ShieldAlert className="mb-4 h-10 w-10 text-destructive" />
        <h1 className="font-display text-xl font-semibold">Super administrator access required</h1>
        <p className="mt-2 text-sm text-muted-foreground">Vet Admin is restricted to DairiQ super administrators and system administrators.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 md:p-6">
      <div className="space-y-2">
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link href="/app/platform"><ArrowLeft className="mr-2 h-4 w-4" />Back to Super Admin</Link>
        </Button>
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10">
            <Stethoscope className="h-6 w-6 text-primary" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold">Vet Admin</h1>
            <p className="text-sm text-muted-foreground">Manage the veterinary platform, commercial settings and operations.</p>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {sections.map((section) => {
          const Icon = section.icon;
          return (
            <Link key={section.href} href={section.href} className="group block">
              <Card className="h-full transition-colors group-hover:border-primary/40">
                <CardHeader className="flex flex-row items-start gap-3 space-y-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted">
                    <Icon className="h-5 w-5 text-primary" />
                  </div>
                  <div className="min-w-0">
                    <CardTitle className="text-base">{section.title}</CardTitle>
                    <CardDescription className="mt-1">{section.description}</CardDescription>
                  </div>
                </CardHeader>
                <CardContent>
                  <span className="text-sm font-medium text-primary">Open section →</span>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
