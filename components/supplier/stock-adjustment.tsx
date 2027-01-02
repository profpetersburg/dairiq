'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { usePreferences } from '@/lib/preferences-context';
import { useSupplier } from '@/lib/use-supplier';
import { fetchSupplierCatalogue, formatQuantity, type SupplierProduct } from '@/lib/marketplace';
import { isLivestockUnit, isWholeAnimalCount } from '@/lib/marketplace-livestock';
import { supabase } from '@/lib/supabase';
import { timeout } from '@/components/driver/journey';
import { toast } from 'sonner';
import { adjustedQuantity, type StockMode } from './portal-workflow';

export function StockAdjustment({ product, online, onClose, onSaved }: {
  product: SupplierProduct; online: boolean; onClose: () => void; onSaved: () => Promise<void>;
}) {
  const { t } = usePreferences();
  const { reportError } = useSupplier();
  const [mode, setMode] = useState<StockMode>('add');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const [movement, setMovement] = useState('RESTOCK');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const livestock = isLivestockUnit(product.unit);
  const next = livestock && !isWholeAnimalCount(quantity) ? null : adjustedQuantity(mode, Number(product.stock_on_hand), quantity, Number(product.stock_reserved));

  const save = async () => {
    if (!online || lock.current || next == null || !reason.trim()) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      // The RPC takes an absolute quantity; don't overwrite a quantity changed since the sheet opened.
      const fresh = (await timeout(fetchSupplierCatalogue())).find(value => value.id === product.id);
      if (!fresh || Number(fresh.stock_on_hand) !== Number(product.stock_on_hand) || Number(fresh.stock_reserved) !== Number(product.stock_reserved)) {
        setError(t('mp.sui.stockChanged'));
        await onSaved();
        return;
      }
      const { error: failure } = await supabase.rpc('set_product_stock', {
        p_product_id: product.id, p_new_quantity: next, p_reason: reason.trim(), p_movement_type: movement,
      });
      if (failure) throw failure;
      toast.success(t('mp.prod.adjustSaved'));
      onClose();
      await onSaved();
    } catch (failure) {
      reportError(failure);
      setError(t('mp.saveFailed'));
    } finally { lock.current = false; setBusy(false); }
  };

  return (
    <Sheet open onOpenChange={value => { if (!value && !busy) onClose(); }}>
      <SheetContent side="bottom" className="mx-auto max-h-[95dvh] max-w-lg space-y-4 overflow-y-auto rounded-t-[20px] pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <SheetHeader><SheetTitle>{t('mp.prod.adjustTitle')}</SheetTitle><SheetDescription>{product.name}</SheetDescription></SheetHeader>
        <div className="rounded-2xl bg-primary/10 p-4"><p className="text-sm text-muted-foreground">{t('mp.prod.stock')}</p><p className="font-display text-2xl font-bold tabular-nums">{formatQuantity(product.stock_on_hand)} {product.unit}</p></div>
        <div className="grid grid-cols-3 gap-2" role="group" aria-label={t('mp.prod.adjustType')}>
          {(['add', 'remove', 'set'] as const).map(value => <Button key={value} variant={mode === value ? 'default' : 'outline'} aria-pressed={mode === value} className="min-h-11 rounded-full px-2" onClick={() => { setMode(value); setMovement(value === 'add' ? 'RESTOCK' : value === 'remove' ? 'DAMAGE' : 'ADJUSTMENT'); }}>{t(`mp.sui.stock.${value}`)}</Button>)}
        </div>
        <Label htmlFor="stock-quantity">{t(mode === 'set' ? 'mp.prod.newQuantity' : 'mp.sui.stockQuantity')}</Label>
        <Input id="stock-quantity" inputMode={livestock ? "numeric" : "decimal"} className="min-h-11" value={quantity} onChange={event => setQuantity(event.target.value)} />
        {livestock && <p className="text-xs text-muted-foreground">{t('mp.livestock.wholeAnimals')}</p>}
        <p className="text-sm text-muted-foreground">{t('mp.prod.newQuantity')}: <strong>{next == null ? '—' : formatQuantity(next)}</strong></p>
        <Label htmlFor="stock-movement">{t('mp.prod.adjustType')}</Label>
        <Select value={movement} onValueChange={setMovement}><SelectTrigger id="stock-movement" className="min-h-11"><SelectValue /></SelectTrigger><SelectContent>{['RESTOCK', 'ADJUSTMENT', 'RETURN', 'DAMAGE'].map(value => <SelectItem key={value} value={value}>{t(`mp.prod.movement.${value}`)}</SelectItem>)}</SelectContent></Select>
        <Label htmlFor="stock-reason">{t('mp.prod.adjustReason')}</Label>
        <Input id="stock-reason" value={reason} onChange={event => setReason(event.target.value)} className="min-h-11" placeholder={t('mp.prod.adjustReasonPlaceholder')} />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button className="min-h-14 w-full rounded-full" disabled={!online || busy || next == null || !reason.trim()} onClick={() => void save()}>{t('common.save')}</Button>
      </SheetContent>
    </Sheet>
  );
}
