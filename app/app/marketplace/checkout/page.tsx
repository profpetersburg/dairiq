'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  MapPin, Loader2, CheckCircle2, AlertTriangle, Truck, CreditCard,
  Smartphone, ShoppingBasket, PackageOpen, ArrowLeft, Apple, ExternalLink,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useFarm } from '@/lib/farm-context';
import { usePreferences } from '@/lib/preferences-context';
import { useBasket } from '@/lib/marketplace-basket';
import {
  formatMoney, formatQuantity, productImageUrl,
  fetchDeliveryZones, quoteDeliveryFee, type DeliveryZone, type MarketplaceOrder,
} from '@/lib/marketplace';
import { cn } from '@/lib/utils';

type Stage = 'form' | 'paying' | 'placed';
type PayMethod = 'mpesa' | 'apple_pay' | 'card';

declare global {
  interface Window {
    ApplePaySession?: { canMakePayments: () => boolean };
  }
}

export default function CheckoutPage() {
  const { t } = usePreferences();
  const { farm } = useFarm();
  const router = useRouter();
  const { basket, subtotal, clearBasket } = useBasket();

  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [zonesLoaded, setZonesLoaded] = useState(false);
  const [zoneId, setZoneId] = useState('');
  const [quotedFee, setQuotedFee] = useState<number | null>(null);
  const [address, setAddress] = useState('');
  const [instructions, setInstructions] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [method, setMethod] = useState<PayMethod>('mpesa');
  const [applePayAvailable, setApplePayAvailable] = useState(false);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [stage, setStage] = useState<Stage>('form');
  const [submitting, setSubmitting] = useState(false);
  const [paying, setPaying] = useState(false);
  const [order, setOrder] = useState<MarketplaceOrder | null>(null);
  const [payMessage, setPayMessage] = useState('');
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Support re-paying an existing pending order via ?order=<id>
  const searchParams = useSearchParams();
  const existingOrderId = searchParams.get('order');

  const supplierId = basket?.supplierId ?? null;

  useEffect(() => {
    try {
      setApplePayAvailable(Boolean(window.ApplePaySession?.canMakePayments()));
    } catch {
      setApplePayAvailable(false);
    }
  }, []);

  useEffect(() => {
    if (!supplierId) return;
    let cancelled = false;
    (async () => {
      try {
        const rows = await fetchDeliveryZones(supplierId);
        if (cancelled) return;
        setZones(rows);
        if (rows.length === 1) setZoneId(rows[0].id);
      } catch {
        if (!cancelled) setZones([]);
      }
      if (!cancelled) setZonesLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [supplierId]);

  const selectedZone = useMemo(
    () => zones.find((z) => z.id === zoneId) ?? null,
    [zones, zoneId]
  );

  const weightKg = useMemo(
    () =>
      (basket?.lines ?? []).reduce(
        (sum, line) => sum + (line.packSize ?? 0) * line.quantity,
        0
      ),
    [basket]
  );

  // Ask the server what this delivery costs rather than recomputing the rules here,
  // so the amount shown is exactly what create_marketplace_order will charge.
  useEffect(() => {
    if (!zoneId) {
      setQuotedFee(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const fee = await quoteDeliveryFee(zoneId, subtotal, weightKg > 0 ? weightKg : null);
        if (!cancelled) setQuotedFee(fee);
      } catch {
        if (!cancelled) setQuotedFee(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [zoneId, subtotal, weightKg]);

  const deliveryFee = selectedZone ? quotedFee : null;

  const total = subtotal + (deliveryFee ?? 0);

  const captureLocation = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      toast.error(t('mp.checkout.locationUnsupported'));
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocating(false);
        toast.success(t('mp.checkout.locationCaptured'));
      },
      () => {
        setLocating(false);
        toast.error(t('mp.checkout.locationDenied'));
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  }, [t]);

  const handlePlaceOrder = async () => {
    if (!basket) return;
    setError('');
    if (!address.trim()) {
      setError(t('mp.checkout.missingAddress'));
      return;
    }
    if (zones.length > 0 && !zoneId) {
      setError(t('mp.checkout.missingZone'));
      return;
    }
    if (method === 'mpesa' && !phone.trim()) {
      setError(t('mp.checkout.missingPhone'));
      return;
    }
    if (method === 'mpesa' && !/^(?:\+?254|0)?7\d{8}$/.test(phone.replace(/\s/g, ''))) {
      setError(t('mp.checkout.invalidPhone'));
      return;
    }

    // Opened during the click so the browser does not block it as an unrequested popup.
    const payWindow = method !== 'mpesa' ? window.open('', '_blank') : null;

    setSubmitting(true);
    try {
      const { data, error: rpcErr } = await supabase.rpc('create_marketplace_order', {
        p_supplier_id: basket.supplierId,
        p_items: basket.lines.map((l) => ({ product_id: l.productId, quantity: l.quantity })),
        p_delivery_address: address.trim(),
        p_delivery_zone_id: zoneId || null,
        p_delivery_lat: coords?.lat ?? null,
        p_delivery_lng: coords?.lng ?? null,
        p_delivery_instructions: instructions.trim() || null,
        p_farm_id: farm?.id ?? null,
      });

      if (rpcErr) {
        payWindow?.close();
        setError(rpcErr.message || t('mp.checkout.failed'));
        setSubmitting(false);
        return;
      }

      const placed = data as MarketplaceOrder;
      setOrder(placed);
      clearBasket();
      setStage('placed');

      if (method === 'mpesa') {
        await initiatePayment(placed.id);
      } else {
        await startPaystackPayment(placed.id, payWindow);
      }
    } catch {
      payWindow?.close();
      setError(t('mp.checkout.failed'));
    }
    setSubmitting(false);
  };

  const startPaystackPayment = async (orderId: string, payWindow: Window | null) => {
    setPaying(true);
    setPayMessage('');
    setCheckoutUrl(null);
    try {
      const { data: session } = await supabase.auth.getSession();
      const token = session?.session?.access_token;
      if (!token) throw new Error('no session');
      const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/marketplace-paystack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          action: 'initialize',
          orderId,
          channel: method === 'apple_pay' ? 'apple_pay' : 'card',
          callbackOrigin: window.location.origin,
        }),
      });
      const result = await res.json();
      if (typeof result?.url !== 'string' || !result.url.startsWith('https://')) {
        payWindow?.close();
        setPayMessage(result?.error || t('mp.checkout.payFailed'));
        setPaying(false);
        return;
      }
      setCheckoutUrl(result.url);
      if (payWindow && !payWindow.closed) {
        payWindow.location.href = result.url;
        setPayMessage(t('mp.checkout.cardHint'));
      } else {
        setPayMessage(t('mp.checkout.cardBlocked'));
      }
      setStage('paying');
      pollPayment(orderId, 'paystack');
    } catch {
      payWindow?.close();
      setPayMessage(t('mp.checkout.payFailed'));
    }
    setPaying(false);
  };

  const verifyPaystack = async (orderId: string): Promise<string | null> => {
    const { data: session } = await supabase.auth.getSession();
    const token = session?.session?.access_token;
    if (!token) return null;
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/marketplace-paystack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: 'verify', orderId }),
    });
    const result = await res.json();
    return typeof result?.status === 'string' ? result.status : null;
  };

  const initiatePayment = async (orderId: string) => {
    setPaying(true);
    setPayMessage('');
    try {
      // Reconcile any stale pending payments for this order before retrying
      await supabase.rpc('reconcile_stale_marketplace_payments', {
        p_stale_minutes: 5,
        p_order_id: orderId,
      });

      const { data: session } = await supabase.auth.getSession();
      const token = session?.session?.access_token;
      if (!token) {
        setPayMessage(t('mp.checkout.payFailed'));
        setPaying(false);
        return;
      }
      const url = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/marketplace-payment`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ orderId, phone }),
      });
      const result = await res.json();
      if (result?.status === 'STK_SENT') {
        setStage('paying');
        setPayMessage(result.message ?? t('mp.checkout.paySent'));
        pollPayment(orderId);
      } else {
        setPayMessage(result?.message || result?.error || t('mp.checkout.payFailed'));
      }
    } catch {
      setPayMessage(t('mp.checkout.payFailed'));
    }
    setPaying(false);
  };

  const pollPayment = useCallback((orderId: string, provider: 'mpesa' | 'paystack' = 'mpesa') => {
    if (pollRef.current) clearInterval(pollRef.current);
    let attempts = 0;
    const maxAttempts = provider === 'paystack' ? 100 : 60;
    pollRef.current = setInterval(async () => {
      attempts += 1;
      if (provider === 'paystack') {
        const status = await verifyPaystack(orderId).catch(() => null);
        if (status === 'PAID') {
          if (pollRef.current) clearInterval(pollRef.current);
          pollRef.current = null;
          toast.success(t('mp.status.PAID'));
          router.push(`/app/marketplace/orders/${orderId}`);
          return;
        }
        if (status === 'FAILED' || attempts >= maxAttempts) {
          if (pollRef.current) clearInterval(pollRef.current);
          pollRef.current = null;
          setStage('placed');
          setPayMessage(status === 'FAILED' ? t('mp.checkout.payFailed') : t('mp.checkout.cardTimeout'));
        }
        return;
      }
      const { data, error } = await supabase
        .from('marketplace_orders')
        .select('status')
        .eq('id', orderId)
        .maybeSingle();
      if (error) return;
      if (data?.status && data.status !== 'PENDING_PAYMENT') {
        if (pollRef.current) clearInterval(pollRef.current);
        pollRef.current = null;
        toast.success(t('mp.status.PAID'));
        router.push(`/app/marketplace/orders/${orderId}`);
        return;
      }
      if (attempts >= maxAttempts) {
        if (pollRef.current) clearInterval(pollRef.current);
        pollRef.current = null;
        setPayMessage(t('mp.checkout.payHint'));
      }
    }, 3000);
  }, [router, t]);

  // Cleanup polling on unmount
  useEffect(() => {
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, []);

  // Handle re-payment of an existing pending order
  useEffect(() => {
    if (!existingOrderId) return;
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await supabase
          .from('marketplace_orders')
          .select('*')
          .eq('id', existingOrderId)
          .maybeSingle();
        if (cancelled || error || !data) return;
        if (data.status === 'PENDING_PAYMENT') {
          setOrder(data as MarketplaceOrder);
          setStage('placed');
        } else {
          router.push(`/app/marketplace/orders/${existingOrderId}`);
        }
      } catch {
        // ignore — fall through to normal checkout
      }
    })();
    return () => { cancelled = true; };
  }, [existingOrderId, router]);

  if ((!basket || basket.lines.length === 0) && stage === 'form') {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <PageHeader title={t('mp.checkout.title')} />
        <EmptyState
          icon={PackageOpen}
          title={t('mp.basket.empty')}
          action={
            <Link href="/app/marketplace">
              <Button>{t('mp.basket.continueShopping')}</Button>
            </Link>
          }
          bordered={false}
          className="py-14"
        />
      </div>
    );
  }

  if (stage === 'placed' || stage === 'paying') {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <Card>
          <CardContent className="space-y-4 py-10 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-leaf-50">
              <CheckCircle2 className="h-7 w-7 text-leaf-600" aria-hidden />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold">{t('mp.checkout.placed')}</h1>
              <p className="mt-1 text-sm text-muted-foreground">{t('mp.checkout.placedBody')}</p>
            </div>
            {order && (
              <p className="font-mono text-sm font-semibold" data-numeric>{order.order_number}</p>
            )}

            {method !== 'mpesa' && (
              <div className="space-y-3 pt-2">
                {stage === 'paying' && (
                  <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground" aria-busy="true">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    {t('mp.checkout.cardWaiting')}
                  </div>
                )}
                {payMessage && <p className="text-sm text-muted-foreground">{payMessage}</p>}
                {stage === 'paying' && checkoutUrl && (
                  <a href={checkoutUrl} target="_blank" rel="noopener noreferrer">
                    <Button variant="outline">
                      <ExternalLink className="mr-1.5 h-4 w-4" aria-hidden />
                      {t('mp.checkout.openPayment')}
                    </Button>
                  </a>
                )}
                {stage === 'placed' && (
                  <Button
                    disabled={paying}
                    onClick={() => order && startPaystackPayment(order.id, window.open('', '_blank'))}
                    className={method === 'apple_pay' ? 'bg-black text-white hover:bg-black/85' : undefined}
                  >
                    {paying ? (
                      <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />
                    ) : method === 'apple_pay' ? (
                      <Apple className="mr-1.5 h-4 w-4" aria-hidden />
                    ) : (
                      <CreditCard className="mr-1.5 h-4 w-4" aria-hidden />
                    )}
                    {method === 'apple_pay' ? t('mp.checkout.payApplePay') : t('mp.checkout.payNow')}
                  </Button>
                )}
              </div>
            )}

            {method === 'mpesa' && (
              <div className="space-y-3 pt-2">
                {stage === 'placed' && !paying && (
                  <div className="space-y-1.5 text-left">
                    <Label htmlFor="retry-phone">{t('mp.checkout.phone')}</Label>
                    <Input
                      id="retry-phone"
                      inputMode="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder={t('mp.checkout.phonePlaceholder')}
                    />
                  </div>
                )}
                {stage === 'paying' || paying ? (
                  <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground" aria-busy="true">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    {t('mp.checkout.paying')}
                  </div>
                ) : null}
                {payMessage && (
                  <p className="text-sm text-muted-foreground">{payMessage}</p>
                )}
                {error && (
                  <div className="flex items-start gap-2 rounded-tile border border-danger-500/25 bg-danger-50 px-3 py-2" role="alert">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger-600" aria-hidden />
                    <p className="text-xs text-danger-700">{error}</p>
                  </div>
                )}
                {stage === 'placed' && !paying && (
                  <Button
                    onClick={() => {
                      if (!phone.trim()) {
                        setError(t('mp.checkout.missingPhone'));
                        return;
                      }
                      if (!/^(?:\+?254|0)?7\d{8}$/.test(phone.replace(/\s/g, ''))) {
                        setError(t('mp.checkout.invalidPhone'));
                        return;
                      }
                      setError('');
                      if (order) initiatePayment(order.id);
                    }}
                  >                    <Smartphone className="mr-1.5 h-4 w-4" aria-hidden />
                    {t('mp.checkout.payNow')}
                  </Button>
                )}
              </div>
            )}

            <div className="flex flex-wrap justify-center gap-2 pt-1">
              {order && (
                <Link href={`/app/marketplace/orders/${order.id}`}>
                  <Button variant="outline">{t('mp.checkout.viewOrder')}</Button>
                </Link>
              )}
              <Link href="/app/marketplace">
                <Button variant="ghost">{t('mp.basket.continueShopping')}</Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!basket) return null;

  const methodOptions: { id: PayMethod; label: string; icon: typeof CreditCard }[] = [
    { id: 'mpesa', label: t('mp.checkout.mpesa'), icon: Smartphone },
    ...(applePayAvailable
      ? [{ id: 'apple_pay' as const, label: t('mp.checkout.applePay'), icon: Apple }]
      : []),
    { id: 'card', label: t('mp.checkout.card'), icon: CreditCard },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex items-center gap-3">
        <Link href="/app/marketplace/basket">
          <Button variant="ghost" size="sm" className="h-9 w-9 p-0" aria-label={t('mp.onb.back')}>
            <ArrowLeft className="h-4 w-4" aria-hidden />
          </Button>
        </Link>
        <PageHeader title={t('mp.checkout.title')} description={t('mp.checkout.subtitle')} />
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Truck className="h-4 w-4 text-primary" aria-hidden />
                {t('mp.checkout.deliveryTitle')}
              </CardTitle>
              <CardDescription>{basket.supplierName}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="address">{t('mp.checkout.address')}</Label>
                <Textarea
                  id="address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder={t('mp.checkout.addressPlaceholder')}
                  rows={2}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="instructions">{t('mp.checkout.instructions')}</Label>
                <Textarea
                  id="instructions"
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder={t('mp.checkout.instructionsPlaceholder')}
                  rows={2}
                />
              </div>

              <div className="space-y-1.5">
                <Label>{t('mp.checkout.zone')}</Label>
                {zonesLoaded && zones.length === 0 ? (
                  <p className="rounded-tile border border-gold-500/30 bg-gold-50 px-3 py-2 text-xs text-gold-700">
                    {t('mp.checkout.noZones')}
                  </p>
                ) : (
                  <Select value={zoneId} onValueChange={setZoneId}>
                    <SelectTrigger>
                      <SelectValue placeholder={t('mp.checkout.zonePlaceholder')} />
                    </SelectTrigger>
                    <SelectContent>
                      {zones.map((z) => (
                        <SelectItem key={z.id} value={z.id}>
                          {z.name}
                          {z.flat_fee != null ? ` — ${formatMoney(Number(z.flat_fee), basket.currency)}` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                {selectedZone && (
                  <p className="text-xs text-muted-foreground">
                    {t('mp.checkout.eta')}:{' '}
                    {selectedZone.estimated_days_min != null && selectedZone.estimated_days_max != null
                      ? t('mp.checkout.etaDays', {
                          min: selectedZone.estimated_days_min,
                          max: selectedZone.estimated_days_max,
                        })
                      : t('mp.checkout.etaOneDay')}
                  </p>
                )}
              </div>

              <div className="rounded-tile border border-border p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-sm font-medium">
                      <MapPin className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                      {coords ? t('mp.checkout.locationCaptured') : t('mp.checkout.useLocation')}
                    </p>
                    {coords && (
                      <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                        {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
                      </p>
                    )}
                  </div>
                  {coords ? (
                    <Button variant="ghost" size="sm" onClick={() => setCoords(null)}>
                      {t('mp.checkout.clearLocation')}
                    </Button>
                  ) : (
                    <Button variant="outline" size="sm" onClick={captureLocation} disabled={locating}>
                      {locating ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : t('mp.checkout.useLocation')}
                    </Button>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <CreditCard className="h-4 w-4 text-primary" aria-hidden />
                {t('mp.checkout.paymentTitle')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div
                role="radiogroup"
                aria-label={t('mp.checkout.paymentTitle')}
                className={cn('grid gap-2', methodOptions.length === 3 ? 'grid-cols-3' : 'grid-cols-2')}
              >
                {methodOptions.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={method === id}
                    onClick={() => setMethod(id)}
                    className={cn(
                      'flex min-h-touch items-center justify-center gap-2 rounded-tile border px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      method === id
                        ? id === 'apple_pay'
                          ? 'border-black bg-black text-white'
                          : 'border-brand-200 bg-brand-50 text-brand-700'
                        : 'border-border hover:bg-muted'
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden />
                    {label}
                  </button>
                ))}
              </div>

              {method !== 'mpesa' && (
                <p className="text-xs text-muted-foreground">
                  {method === 'apple_pay' ? t('mp.checkout.applePayNote') : t('mp.checkout.cardNote')}
                </p>
              )}

              {method === 'mpesa' && (
                <div className="space-y-1.5">
                  <Label htmlFor="phone">{t('mp.checkout.phone')}</Label>
                  <Input
                    id="phone"
                    inputMode="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder={t('mp.checkout.phonePlaceholder')}
                  />
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div>
          <Card className="lg:sticky lg:top-4">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{t('mp.checkout.summaryTitle')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="max-h-56 space-y-2 overflow-auto">
                {basket.lines.map((line) => {
                  const image = productImageUrl(line.imagePath);
                  return (
                    <div key={line.productId} className="flex items-center gap-2">
                      <div className="h-9 w-9 shrink-0 overflow-hidden rounded-md bg-muted">                        {image ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={image} alt={line.name} className="h-full w-full object-cover" loading="lazy" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center">
                            <PackageOpen className="h-4 w-4 text-muted-foreground/60" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium">{line.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatQuantity(line.quantity)} × {formatMoney(line.unitPrice, line.currency)}
                        </p>
                      </div>
                      <span className="text-xs font-medium tabular-nums">
                        {formatMoney(line.unitPrice * line.quantity, line.currency)}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="space-y-2 border-t border-border pt-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t('mp.basket.subtotal')}</span>
                  <span className="tabular-nums">{formatMoney(subtotal, basket.currency)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t('mp.basket.delivery')}</span>
                  <span className="tabular-nums">
                    {deliveryFee == null ? (
                      <span className="text-xs text-muted-foreground">{t('mp.checkout.feePending')}</span>
                    ) : (
                      formatMoney(deliveryFee, basket.currency)
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-border pt-2">
                  <span className="font-semibold">{t('mp.basket.total')}</span>
                  <span className="font-display text-lg font-bold tabular-nums" data-numeric>{formatMoney(total, basket.currency)}</span>
                </div>
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-tile border border-danger-500/25 bg-danger-50 px-3 py-2" role="alert">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger-600" aria-hidden />
                  <p className="text-xs text-danger-700">{error}</p>
                </div>
              )}

              <Button
                className={cn('w-full', method === 'apple_pay' && 'bg-black text-white hover:bg-black/85')}
                onClick={handlePlaceOrder}
                disabled={submitting}
              >
                {submitting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                    {t('mp.checkout.placing')}
                  </>
                ) : method === 'apple_pay' ? (
                  <>
                    <Apple className="mr-1.5 h-4 w-4" aria-hidden />
                    {t('mp.checkout.placeApplePay')}
                  </>
                ) : (
                  <>
                    <ShoppingBasket className="mr-1.5 h-4 w-4" aria-hidden />
                    {t('mp.checkout.placeOrder')}
                  </>
                )}
              </Button>

              <Badge variant="secondary" className="w-full justify-center py-1.5 text-xs font-normal">
                {t('mp.basket.singleSupplier')}
              </Badge>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
