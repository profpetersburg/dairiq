'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2 } from 'lucide-react';

export function DriverDeliveryCodeSheet({ orderNumber, online, busy, onClose, onVerify }:
  { orderNumber: string; online: boolean; busy: boolean; onClose: () => void; onVerify: (code: string) => Promise<string | null> }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    if (!online || busy || !/^\d{6}$/.test(code)) return;
    const message = await onVerify(code);
    if (message) { setCode(''); setError(message); }
  };
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="max-w-[calc(100%-2rem)] sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Confirm delivery with buyer code</DialogTitle>
        <DialogDescription>Order {orderNumber}. Ask the buyer for the six-digit code shown in DairiQ after you arrive. The buyer must have received their goods.</DialogDescription>
      </DialogHeader>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); void submit(); }}>
        <div className="space-y-2">
          <Label htmlFor="buyer-delivery-code">Buyer delivery code</Label>
          <Input id="buyer-delivery-code" type="text" inputMode="numeric" autoComplete="one-time-code"
            maxLength={6} value={code} onChange={e => { setCode(e.target.value.replace(/\D/g, '').slice(0,6)); setError(null); }}
            disabled={busy || !online} className="h-14 text-center text-2xl font-mono tracking-[0.25em]" aria-invalid={Boolean(error)} />
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!online && <p role="status" className="text-sm text-muted-foreground">Reconnect to verify the code.</p>}
        <Button type="submit" className="h-12 w-full rounded-full" disabled={busy || !online || !/^\d{6}$/.test(code)}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin"/>} Verify code and complete delivery
        </Button>
      </form>
    </DialogContent>
  </Dialog>;
}
