'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowDownLeft, ArrowUpRight, Loader2, RefreshCw, Wallet } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import { formatMoney, formatDate } from '@/lib/marketplace';

type WalletTransaction = {
  id: string;
  transaction_type: 'CREDIT' | 'DEBIT';
  amount: number | string;
  currency: string;
  description: string;
  order_id: string | null;
  created_at: string;
};

export default function MarketplaceWalletPage() {
  const [balance, setBalance] = useState(0);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const [wallet, ledger] = await Promise.all([
      supabase.rpc('marketplace_wallet_balance', { p_currency: 'KES' }),
      supabase.from('marketplace_wallet_transactions')
        .select('id,transaction_type,amount,currency,description,order_id,created_at')
        .order('created_at', { ascending: false })
        .limit(50),
    ]);
    if (wallet.error || ledger.error) {
      setError(wallet.error?.message || ledger.error?.message || 'Could not load your wallet.');
    } else {
      setBalance(Number(wallet.data ?? 0));
      setTransactions((ledger.data ?? []) as WalletTransaction[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader title="DairiQ wallet" description="Your marketplace refund credits and spending history." actions={
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw className="mr-2 h-4 w-4" />Refresh
        </Button>
      } />
      <Card className="border-primary/20 bg-primary/5">
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div>
            <p className="text-sm text-muted-foreground">Available balance</p>
            <p className="mt-1 font-display text-3xl font-bold tabular-nums" data-numeric>{formatMoney(balance, 'KES')}</p>
            <p className="mt-1 text-xs text-muted-foreground">KES wallet balance for marketplace checkout only. Wallet credit cannot be withdrawn.</p>
          </div>
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary"><Wallet className="h-6 w-6" /></div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">Recent transactions</CardTitle>
          <Badge variant="secondary">{transactions.length} transactions</Badge>
        </CardHeader>
        <CardContent>
          {loading ? <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin" /></div>
            : error ? <div className="space-y-3 py-6 text-sm text-destructive"><p>{error}</p><Button variant="outline" size="sm" onClick={() => void load()}>Try again</Button></div>
            : transactions.length === 0 ? <EmptyState icon={Wallet} title="No wallet transactions yet" description="Eligible cancelled-order refunds will appear here once credited." bordered={false} className="py-10" />
            : <div className="divide-y divide-border">
              {transactions.map((tx) => {
                const credit = tx.transaction_type === 'CREDIT';
                return <div key={tx.id} className="flex flex-wrap items-center gap-3 py-3">
                  <div className={credit ? 'flex h-9 w-9 items-center justify-center rounded-full bg-leaf-50 text-leaf-700' : 'flex h-9 w-9 items-center justify-center rounded-full bg-muted text-muted-foreground'}>
                    {credit ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{tx.description}</p>
                    <p className="text-xs text-muted-foreground">{formatDate(tx.created_at)}</p>
                  </div>
                  <p className={credit ? 'font-semibold tabular-nums text-leaf-700' : 'font-semibold tabular-nums'}>{credit ? '+' : '−'}{formatMoney(Number(tx.amount), tx.currency)}</p>
                  {tx.order_id && <Link href={`/app/marketplace/orders/${tx.order_id}`} className="text-xs font-medium underline underline-offset-2">Order</Link>}
                </div>;
              })}
            </div>}
        </CardContent>
      </Card>
      <div className="flex flex-wrap gap-2">
        <Button asChild><Link href="/app/marketplace">Shop marketplace</Link></Button>
        <Button asChild variant="outline"><Link href="/app/marketplace/orders">My orders</Link></Button>
      </div>
    </div>
  );
}
