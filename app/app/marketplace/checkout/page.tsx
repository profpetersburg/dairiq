'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Loader2, CheckCircle2, AlertTriangle, Truck, CreditCard,
  Smartphone, ShoppingBasket, PackageOpen, ArrowLeft, ExternalLink,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import { toast } from 'sonner';
import { usePaymentProviders, providerEnabled, PAYMENT_METHODS_UNAVAILABLE, PAYMENT_PROVIDER_DISABLED } from '@/lib/use-payment-providers';
import { supabase } from '@/lib/supabase';
import { useFarm } from '@/lib/farm-context';
import { usePreferences } from '@/lib/preferences-context';
import { useBasket } from '@/lib/marketplace-basket';
import {
  formatMoney, formatQuantity, productImageUrl,
  quoteMarketplaceRoute, type MarketplaceOrder, type MarketplaceRouteQuote,
} from '@/lib/marketplace';
import { isLivestockUnit } from '@/lib/marketplace-livestock';
import { cn } from '@/lib/utils';
import { normaliseContactPhone } from '@/lib/marketplace-phone';
import { LocationPicker } from '@/components/marketplace/location-picker';

type Stage = 'form' | 'paying' | 'placed';
type PayMethod = 'mpesa' | 'paystack';
type FulfilmentMethod = 'DELIVERY' | 'COLLECTION';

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

  const [vehicleOptions, setVehicleOptions] = useState<{ vehicleType: string; availableCount: number; maxLoadKg: number; maxVolumeLitres: number | null; deliveryFee: number; isRural: boolean; availabilityLabel: string }[]>([]);
  const [vehicleOptionsLoading, setVehicleOptionsLoading] = useState(false);
  const [vehicleOptionsError, setVehicleOptionsError] = useState('');
  const [selectedVehicleType, setSelectedVehicleType] = useState('');
  const [loadSummary, setLoadSummary] = useState<{ weightKg: number; volumeLitres: number | null } | null>(null);
  const [collectionAddress, setCollectionAddress] = useState('');
  const [selectedFulfilment, setFulfilmentMethod] = useState<FulfilmentMethod>('DELIVERY');
  const livestockBasket = basket?.lines.some(line => isLivestockUnit(line.unit)) ?? false;
  const fulfilmentMethod: FulfilmentMethod = livestockBasket ? 'COLLECTION' : selectedFulfilment;
  const [routeQuote, setRouteQuote] = useState<MarketplaceRouteQuote | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeRefresh, setRouteRefresh] = useState(0);
  const [routeError, setRouteError] = useState('');
  const [address, setAddress] = useState('');
  const [instructions, setInstructions] = useState('');
  const [deliveryContactPhone, setDeliveryContactPhone] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [method, setMethod] = useState<PayMethod>('mpesa');
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [stage, setStage] = useState<Stage>('form');
  const [submitting, setSubmitting] = useState(false);
  const [paying, setPaying] = useState(false);
  const [order, setOrder] = useState<MarketplaceOrder | null>(null);
  const [recoveryChecking,setRecoveryChecking]=useState(false);
  const [payMessage, setPayMessage] = useState('');
  const [walletBalance, setWalletBalance] = useState(0);
  const [walletLoading, setWalletLoading] = useState(true);
  const [useWallet, setUseWallet] = useState(true);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Support re-paying an existing pending order via ?order=<id>
  const searchParams = useSearchParams();
  const existingOrderId = searchParams.get('order');

  const supplierId = basket?.supplierId ?? null;
  const { settings: paymentProviders, loading: providersLoading } = usePaymentProviders();
  const [mpesaRoute, setMpesaRoute] = useState<boolean | null>(null);
  const [orderRequiresPaystack, setOrderRequiresPaystack] = useState<boolean | null>(null);
  const retryOrderId = order?.id ?? existingOrderId;
  useEffect(() => {
    let active = true;
    setMpesaRoute(null);
    if (!supplierId) return;
    void supabase.rpc('marketplace_mpesa_checkout_required', { p_supplier_id: supplierId }).then(({ data, error }) => {
      if (active && !error) setMpesaRoute(data === true);
    });
    return () => { active = false; };
  }, [supplierId]);
  useEffect(() => {
    let active = true;
    setOrderRequiresPaystack(null);
    if (!retryOrderId) return;
    void supabase.rpc('marketplace_order_requires_paystack', { p_order_id: retryOrderId }).then(({ data, error }) => {
      if (active && !error) setOrderRequiresPaystack(data === true);
    });
    return () => { active = false; };
  }, [retryOrderId]);
  const basketPaystackOnly = livestockBasket || (mpesaRoute === true && fulfilmentMethod === 'COLLECTION' && basket?.currency === 'KES');
  const paystackOnly = stage === 'form' ? basketPaystackOnly : orderRequiresPaystack === true;
  const checkoutRouteKnown = stage === 'form' ? mpesaRoute !== null : orderRequiresPaystack !== null;
  const directAllowed = providerEnabled(paymentProviders, 'mpesa') && checkoutRouteKnown && !paystackOnly;
  const hostedAllowed = providerEnabled(paymentProviders, 'paystack');
  const methodAllowed = method === 'mpesa' ? directAllowed : hostedAllowed;
  const unavailableMessage = providersLoading ? 'Loading payment methods…'
    : !paymentProviders ? PAYMENT_METHODS_UNAVAILABLE
    : paystackOnly && !hostedAllowed ? 'This order requires Paystack, which is currently disabled.'
    : !checkoutRouteKnown ? 'Checking the supplier payment route. Refresh if this does not complete.'
    : PAYMENT_PROVIDER_DISABLED;
  useEffect(() => {
    if (stage === 'paying' || paying || submitting || methodAllowed) return;
    if (directAllowed) setMethod('mpesa');
    else if (hostedAllowed) setMethod('paystack');
  }, [stage, paying, submitting, methodAllowed, directAllowed, hostedAllowed]);
  useEffect(() => { if (basketPaystackOnly) setUseWallet(false); }, [basketPaystackOnly]);

  useEffect(() => {
    let cancelled = false;
    supabase.rpc('marketplace_wallet_balance', { p_currency: basket?.currency ?? 'KES' })
      .then(({ data, error: walletError }) => {
        if (cancelled) return;
        if (!walletError) setWalletBalance(Number(data ?? 0));
        setWalletLoading(false);
      }, () => {
        if (!cancelled) setWalletLoading(false);
      });
    return () => { cancelled = true; };
  }, [basket?.currency]);

  useEffect(() => {
    if (!supplierId) {
      setCollectionAddress('');
      return;
    }
    let cancelled = false;
    supabase.rpc('marketplace_public_supplier_pickup', { p_supplier_id: supplierId })
      .then(({ data }) => {
        if (cancelled) return;
        const row = (data as { physical_address: string | null; county: string | null; town: string | null }[] | null)?.[0];
        setCollectionAddress([row?.physical_address, row?.town, row?.county].filter(Boolean).join(', '));
      })
      .then(undefined, () => { if (!cancelled) setCollectionAddress(''); });
    return () => { cancelled = true; };
  }, [supplierId]);

  useEffect(() => {
    if (fulfilmentMethod !== 'DELIVERY') {
      setRouteQuote(null);
      setRouteError('');
      setRouteLoading(false);
      return;
    }
    if (!supplierId || !coords) {
      setRouteQuote(null);
      setRouteError('');
      setRouteLoading(false);
      return;
    }
    let cancelled = false;
    setRouteLoading(true);
    setRouteError('');
    setRouteQuote(null);
    quoteMarketplaceRoute({ supplierId, destinationLat: coords.lat, destinationLng: coords.lng })
      .then((quote) => { if (!cancelled) setRouteQuote(quote); })
      .catch((err) => { if (!cancelled) setRouteError(err instanceof Error ? err.message : 'Could not calculate the road route.'); })
      .finally(() => { if (!cancelled) setRouteLoading(false); });
    return () => { cancelled = true; };
  }, [fulfilmentMethod, supplierId, coords?.lat, coords?.lng, routeRefresh]);

  useEffect(() => {
    if (fulfilmentMethod !== 'DELIVERY' || !supplierId || !routeQuote || !basket || !coords) {
      setVehicleOptions([]);
      setSelectedVehicleType('');
      setLoadSummary(null);
      setVehicleOptionsError('');
      setVehicleOptionsLoading(false);
      return;
    }
    let cancelled = false;
    setVehicleOptionsLoading(true);
    setVehicleOptionsError('');
    setVehicleOptions([]);
    setSelectedVehicleType('');
    supabase.rpc('marketplace_delivery_vehicle_options_for_destination', {
      p_supplier_id: supplierId,
      p_items: basket.lines.map((line) => ({ product_id: line.productId, quantity: line.quantity })),
      p_road_distance_km: routeQuote.roadDistanceKm,
      p_delivery_lat: coords.lat,
      p_delivery_lng: coords.lng,
    }).then(({ data, error }) => {
      if (cancelled) return;
      if (error) {
        setVehicleOptionsError(error.message || 'Could not check vehicle availability.');
        setVehicleOptionsLoading(false);
        return;
      }
      const result = data as { measurementsComplete: boolean; message?: string; weightKg?: number; volumeLitres?: number | null; vehicles?: typeof vehicleOptions } | null;
      if (!result?.measurementsComplete) {
        setVehicleOptionsError(result?.message || 'Product weights must be completed before delivery can be quoted.');
        setVehicleOptionsLoading(false);
        return;
      }
      setLoadSummary({ weightKg: Number(result.weightKg ?? 0), volumeLitres: result.volumeLitres == null ? null : Number(result.volumeLitres) });
      setVehicleOptions(result.vehicles ?? []);
      if ((result.vehicles ?? []).length === 0) setVehicleOptionsError('No verified, suitably sized vehicle is currently available near this supplier.');
      setVehicleOptionsLoading(false);
    }, () => {
      if (!cancelled) {
        setVehicleOptionsError('Could not check vehicle availability. Please try again.');
        setVehicleOptionsLoading(false);
      }
    });

    return () => { cancelled = true; };
  }, [fulfilmentMethod, supplierId, routeQuote?.routeQuoteId, basket, coords?.lat, coords?.lng]);


  const selectedVehicle = vehicleOptions.find((v) => v.vehicleType === selectedVehicleType) ?? null;
  const deliveryFee = fulfilmentMethod === 'COLLECTION' ? 0 : selectedVehicle?.deliveryFee ?? null;
  const total = subtotal + (deliveryFee ?? 0);
  const walletPreview = useWallet && !paystackOnly ? Math.min(walletBalance, total) : 0;
  const amountDuePreview = Math.max(total - walletPreview, 0);



  const handlePlaceOrder = async () => {
    if (!basket) return;
    setError('');
    if (!livestockBasket && (!checkoutRouteKnown || (amountDuePreview > 0 && !methodAllowed))) { setError(unavailableMessage); return; }
    if (livestockBasket && !collectionAddress) { setError(t('mp.livestock.pickupMissing')); return; }
    const deliveryPhone = fulfilmentMethod === 'DELIVERY' ? normaliseContactPhone(deliveryContactPhone) : null;
    if (fulfilmentMethod === 'DELIVERY') {
      if (!address.trim()) { setError(t('mp.checkout.missingAddress')); return; }
      if (!deliveryPhone) { setError(t('mp.checkout.invalidDeliveryContact')); return; }
      if (!coords) { setError('Choose a delivery location from the search results or use current location to calculate the road distance and delivery charge.'); return; }
      if (!routeQuote || Date.parse(routeQuote.expiresAt) <= Date.now()) { setError('Your road-distance quote is missing or has expired. Please recalculate the route.'); return; }
      if (!selectedVehicleType || !selectedVehicle) { setError('Select an available vehicle for this delivery.'); return; }
      if (deliveryFee == null) { setError('The delivery charge is still being calculated. Please wait and try again.'); return; }
    }
    if (!livestockBasket && amountDuePreview > 0 && method === 'mpesa' && !phone.trim()) {
      setError(t('mp.checkout.missingPhone'));
      return;
    }
    if (!livestockBasket && amountDuePreview > 0 && method === 'mpesa' && !/^(?:\+?254|0)?7\d{8}$/.test(phone.replace(/\s/g, ''))) {
      setError(t('mp.checkout.invalidPhone'));
      return;
    }

    // Opened during the click so the browser does not block it as an unrequested popup.
    const payWindow = !livestockBasket && amountDuePreview > 0 && method === 'paystack' ? window.open('', '_blank') : null;

    setSubmitting(true);
    try {
      const { data, error: rpcErr } = await supabase.rpc('create_marketplace_order_with_contact', {
        p_supplier_id: basket.supplierId,
        p_items: basket.lines.map((l) => ({ product_id: l.productId, quantity: l.quantity })),
        p_delivery_address: fulfilmentMethod === 'DELIVERY' ? address.trim() : null,
        p_delivery_zone_id: null,
        p_delivery_lat: fulfilmentMethod === 'DELIVERY' ? coords?.lat ?? null : null,
        p_delivery_lng: fulfilmentMethod === 'DELIVERY' ? coords?.lng ?? null : null,
        p_delivery_instructions: fulfilmentMethod === 'DELIVERY' ? instructions.trim() || null : null,
        p_delivery_contact_phone: deliveryPhone,
        p_farm_id: farm?.id ?? null,
        p_fulfilment_method: fulfilmentMethod,
        p_route_quote_id: fulfilmentMethod === 'DELIVERY' ? routeQuote?.routeQuoteId ?? null : null,
        p_selected_vehicle_type: fulfilmentMethod === 'DELIVERY' ? selectedVehicleType : null,
        p_selected_driver_id: null,
      });

      if (rpcErr) {
        payWindow?.close();
        setError(rpcErr.message || t('mp.checkout.failed'));
        setSubmitting(false);
        return;
      }

      const placed = data as MarketplaceOrder;
      if (placed.livestock_reserved_until || livestockBasket) {
        payWindow?.close();
        clearBasket();
        setSubmitting(false);
        toast.success(t('mp.livestock.reserved'));
        router.replace(`/app/marketplace/orders/${placed.id}`);
        return;
      }
      let walletDue = Number(placed.total_amount);
      if (useWallet && !paystackOnly) {
        const { data: walletData, error: walletError } = await supabase.rpc('apply_marketplace_wallet_to_order', { p_order_id: placed.id });
        if (walletError) throw new Error(walletError.message || 'Could not apply your wallet balance.');
        const walletResult = (Array.isArray(walletData) ? walletData[0] : walletData) as { wallet_applied?: number | string; balance_due?: number | string; wallet_balance?: number | string } | null;
        walletDue = Number(walletResult?.balance_due ?? placed.total_amount);
        const walletApplied = Number(walletResult?.wallet_applied ?? 0);
        setWalletBalance(Number(walletResult?.wallet_balance ?? Math.max(walletBalance - walletApplied, 0)));
      }
      setOrder(placed);
      clearBasket();
      setStage('placed');
      if (walletDue <= 0) {
        toast.success('Your order has been paid in full using your DairiQ wallet.');
        router.push(`/app/marketplace/orders/${placed.id}`);
        return;
      }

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
    if (!hostedAllowed) { payWindow?.close(); setPayMessage(unavailableMessage); return; }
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
          channel: 'all',
          callbackOrigin: window.location.origin,
        }),
      });
      const result = await res.json();
      if (result.status === 'PREVIOUS_PAYMENT_CHECKING' || result.status === 'COMPLETED') {
        payWindow?.close();
        setPaying(false);
        if (result.status === 'COMPLETED') {setRecoveryChecking(false);router.push(`/app/marketplace/orders/${orderId}`);}
        else {setRecoveryChecking(true);setPayMessage('We’re checking your previous payment');setStage('placed');}
        return;
      }
      if (typeof result?.url !== 'string' || !result.url.startsWith('https://')) {
        payWindow?.close();
        setPayMessage(result?.error || t('mp.checkout.payFailed'));
        setPaying(false);
        return;
      }
      setCheckoutUrl(result.url);
      if (payWindow && !payWindow.closed) {
        payWindow.location.href = result.url;
        setPayMessage(result.mpesaPilot ? 'Paystack test checkout: supplier earnings are held for eligible M-PESA withdrawal after confirmed collection.' : result.splitPilot ? 'Hosted Paystack checkout: the supplier share is allocated directly by Paystack. No DairiQ wallet or Till funding.' : t('mp.checkout.cardHint'));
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
    if (!directAllowed || recoveryChecking) { setPayMessage(recoveryChecking?'We’re checking your previous payment':unavailableMessage); return; }
    setPaying(true);
    setPayMessage('');
    try {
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
      if (result?.status === 'COMPLETED') {
        setRecoveryChecking(false);
        toast.success('Your previous payment was confirmed. No new payment was started.');
        router.push(`/app/marketplace/orders/${orderId}`);
      } else if (result?.status === 'PREVIOUS_PAYMENT_CHECKING') {
        setRecoveryChecking(true); setPayMessage('We’re checking your previous payment'); setStage('placed');
      } else if (result?.status === 'STK_SENT') {
        setStage('paying');
        setPayMessage(result.message ?? t('mp.checkout.paySent'));
        pollPayment(orderId);
      } else {
        setPayMessage(result?.message || result?.error || t('mp.checkout.payFailed'));
      }
    } catch {
      setRecoveryChecking(true); setPayMessage('We’re checking your previous payment');
    }
    setPaying(false);
  };

  const checkPreviousPayment = async () => {
    if (!order || paying) return;
    setPaying(true);
    try {
      const {data:session}=await supabase.auth.getSession();
      const token=session?.session?.access_token;
      if(!token)throw new Error('No session');
      // Split-settlement orders must continue through their original verification route.
      const result=paystackOnly ? {status:await verifyPaystack(order.id)} : await (await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/marketplace-payment`, {
        method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},
        body:JSON.stringify({action:'check_previous',orderId:order.id}),
      })).json();
      if(result.status==='COMPLETED'||result.status==='PAID'||result.status==='CANCELLED'){
        setRecoveryChecking(false);router.push(`/app/marketplace/orders/${order.id}`);
      } else if(result.status==='READY'||result.status==='FAILED'){
        setRecoveryChecking(false);setStage('placed');setPayMessage(paystackOnly?'The order requires Paystack.':'Your previous payment did not complete. You can now retry with M-Pesa.');
        if(pollRef.current)clearInterval(pollRef.current);pollRef.current=null;
      } else {
        setRecoveryChecking(true);setPayMessage('We’re checking your previous payment');
      }
    } catch { setRecoveryChecking(true);setPayMessage('We’re checking your previous payment'); }
    finally {setPaying(false);}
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
        if (status === 'CANCELLED') {
          if (pollRef.current) clearInterval(pollRef.current);
          pollRef.current = null;
          router.push(`/app/marketplace/orders/${orderId}`);
          return;
        }
        if (status === 'FAILED' || attempts >= maxAttempts) {
          if (pollRef.current) clearInterval(pollRef.current);
          pollRef.current = null;
          setStage('placed');
          setRecoveryChecking(status!=='FAILED');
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
        if (data.livestock_reserved_until) {
          router.replace(`/app/marketplace/orders/${existingOrderId}`);
          return;
        }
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

            {(recoveryChecking || (stage==='paying' && method==='paystack' && !hostedAllowed)) && (
              <div role="status" className="space-y-2 rounded-tile border border-border bg-muted/50 p-3">
                <p className="text-sm font-medium">We’re checking your previous payment</p>
                <Button variant="outline" disabled={paying} onClick={()=>void checkPreviousPayment()}>Check status</Button>
              </div>
            )}
            {stage === 'placed' && !paying && (
              <div className="flex flex-wrap justify-center gap-2">
                {directAllowed && <Button variant={method === 'mpesa' ? 'default' : 'outline'} onClick={() => { setMethod('mpesa'); setError(''); if(!recoveryChecking)setPayMessage(''); }}>M-Pesa</Button>}
                {hostedAllowed && <Button variant={method === 'paystack' ? 'default' : 'outline'} onClick={() => { setMethod('paystack'); setError(''); setPayMessage(''); }}>Paystack</Button>}
                {!directAllowed && !hostedAllowed && <p role="status" className="text-sm text-muted-foreground">{unavailableMessage}</p>}
              </div>
            )}
            {method === 'paystack' && (stage === 'paying' || hostedAllowed) && (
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
                    disabled={paying || recoveryChecking}
                    onClick={() => order && startPaystackPayment(order.id, window.open('', '_blank'))}
                  >
                    {paying ? (
                      <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />
                    ) : (
                      <CreditCard className="mr-1.5 h-4 w-4" aria-hidden />
                    )}
                    {t('mp.checkout.payNow')}
                  </Button>
                )}
              </div>
            )}

            {method === 'mpesa' && (stage === 'paying' || paying || directAllowed) && (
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
                    disabled={recoveryChecking}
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
    { id: 'paystack', label: t('mp.checkout.paystack'), icon: CreditCard },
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
              {livestockBasket && <p className="rounded-tile border bg-muted p-3 text-sm">{t('mp.livestock.checkoutHint')}</p>}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="How would you like to receive your order?">
                <button type="button" role="radio" disabled={livestockBasket} aria-checked={fulfilmentMethod === 'DELIVERY'} onClick={() => setFulfilmentMethod('DELIVERY')}
                  className={cn('rounded-tile border px-3 py-3 text-left text-sm transition-colors', fulfilmentMethod === 'DELIVERY' ? 'border-brand-300 bg-brand-50 text-brand-800' : 'border-border hover:bg-muted', livestockBasket && 'cursor-not-allowed opacity-50')}>
                  <span className="block font-semibold">Deliver to me</span>
                  <span className="mt-0.5 block text-xs opacity-80">Road distance and delivery fee calculated before payment</span>
                </button>
                <button type="button" role="radio" aria-checked={fulfilmentMethod === 'COLLECTION'} onClick={() => setFulfilmentMethod('COLLECTION')}
                  disabled={!collectionAddress}
                  className={cn('rounded-tile border px-3 py-3 text-left text-sm transition-colors', fulfilmentMethod === 'COLLECTION' ? 'border-brand-300 bg-brand-50 text-brand-800' : 'border-border hover:bg-muted', !collectionAddress && 'cursor-not-allowed opacity-50')}>
                  <span className="block font-semibold">I’ll collect</span>
                  <span className="mt-0.5 block text-xs opacity-80">{collectionAddress ? 'Collect directly from the supplier at no delivery charge' : 'Supplier pickup address not yet available'}</span>
                </button>
              </div>
              {fulfilmentMethod === 'COLLECTION' ? (
                <div className="rounded-tile border border-brand-200 bg-brand-50 px-3 py-3 text-sm text-brand-800">
                  You have selected self-collection. No driver will be assigned and no delivery fee will be added. The supplier will confirm when your order is ready for collection.
                  <p className="mt-2 font-medium">Collection point: {collectionAddress}</p>
                </div>
              ) : (
                <>
              <LocationPicker
                label="Delivery destination"
                value={address}
                coordinates={coords}
                onTextChange={(value) => { setAddress(value); setCoords(null); }}
                onSelect={(place) => { setAddress(place.address); setCoords({ lat: place.lat, lng: place.lng }); }}
                onCapture={(location) => { setCoords(location); toast.success('Delivery location captured.'); }}
                helperText="Search for an address, town, village, landmark or business and select a result. You can also use your device's current location."
              />

              <div className="space-y-1.5">
                <Label htmlFor="delivery-contact-phone">{t('mp.checkout.deliveryContactPhone')}</Label>
                <Input
                  id="delivery-contact-phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  required
                  maxLength={32}
                  value={deliveryContactPhone}
                  onChange={(e) => setDeliveryContactPhone(e.target.value)}
                  placeholder={t('mp.checkout.phonePlaceholder')}
                  aria-describedby="delivery-contact-hint"
                />
                <p id="delivery-contact-hint" className="text-xs text-muted-foreground">{t('mp.checkout.deliveryContactHint')}</p>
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

              <div className="space-y-3 rounded-tile border border-border p-3">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="delivery-vehicle">Choose your delivery vehicle</Label>
                  {loadSummary && <span className="text-xs text-muted-foreground">{loadSummary.weightKg.toFixed(1)} kg load</span>}
                </div>
                {!coords && (
                  <p className="rounded-md border border-sky-500/25 bg-sky-50 px-3 py-2 text-xs text-sky-800">
                    Search for your drop-off location or use current location above. We need its map coordinates to calculate the delivery fee and check nearby vehicles.
                  </p>
                )}
                {coords && !routeQuote && routeLoading && (
                  <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />Calculating your route before checking vehicles…</p>
                )}
                {coords && !routeQuote && !routeLoading && routeError && (
                  <p className="rounded-md border border-amber-500/30 bg-amber-50 px-3 py-2 text-xs text-amber-800">We could not calculate the road route, so vehicle options and delivery prices are not available yet. {routeError}</p>
                )}
                {vehicleOptionsLoading && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />Checking vehicle capacity and nearby availability…</p>}
                {vehicleOptionsError && (
                  <div className="rounded-md border border-amber-500/30 bg-amber-50 px-3 py-2 text-xs text-amber-900" role="status">
                    <p className="font-semibold">Delivery vehicle options are unavailable</p>
                    <p className="mt-1">{vehicleOptionsError}</p>
                    <p className="mt-1">This can happen when the basket exceeds configured vehicle capacity, a product is missing weight or volume details, or no verified driver with a matching vehicle is currently available near the supplier. You can try again later or choose self-collection if the supplier offers it.</p>
                  </div>
                )}
                {vehicleOptions.length > 0 && (
                  <>
                    <select
                      id="delivery-vehicle"
                      value={selectedVehicleType}
                      onChange={(event) => setSelectedVehicleType(event.target.value)}
                      disabled={vehicleOptionsLoading}
                      className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <option value="">Select an available vehicle…</option>
                      {vehicleOptions.map((vehicle) => (
                        <option key={vehicle.vehicleType} value={vehicle.vehicleType}>
                          {vehicle.vehicleType.replaceAll('_', ' ')} · up to {Number(vehicle.maxLoadKg).toLocaleString()} kg · {vehicle.availableCount} available · {formatMoney(vehicle.deliveryFee, basket.currency)}
                        </option>
                      ))}
                    </select>


                    {selectedVehicle && (
                      <div className="rounded-md border border-brand-200 bg-brand-50 px-3 py-3 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold">{selectedVehicle.vehicleType.replaceAll('_', ' ')}</span>
                          <span className="font-semibold">{formatMoney(selectedVehicle.deliveryFee, basket.currency)}</span>
                        </div>
                        <p className="mt-1 text-xs text-brand-900">
                          Load capacity: up to {Number(selectedVehicle.maxLoadKg).toLocaleString()} kg
                          {selectedVehicle.maxVolumeLitres != null ? ` · Cargo volume: up to ${Number(selectedVehicle.maxVolumeLitres).toLocaleString()} litres` : ''}
                        </p>
                        <p className="mt-1 text-xs text-brand-900">
                          {selectedVehicle.availableCount} eligible vehicle(s) currently available · {selectedVehicle.availabilityLabel}
                        </p>
                        <p className="mt-1 text-xs text-brand-900">DairiQ automatically matches the nearest suitable available driver after you place your order. You will be notified when the driver accepts.</p>
                        {selectedVehicle.isRural && <p className="mt-1 text-xs text-brand-900">Rural route pricing applies (over 20 km).</p>}
                      </div>
                    )}
                  </>
                )}
              </div>

              {routeLoading && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Calculating road route…</p>}
              {routeError && <p className="rounded-md border border-amber-500/30 bg-amber-50 px-3 py-2 text-xs text-amber-800">{routeError}</p>}
              {routeQuote && <p className="text-xs text-muted-foreground">Road route: <strong>{routeQuote.roadDistanceKm.toFixed(2)} km</strong>{routeQuote.durationSeconds != null ? ` · approx. ${Math.max(1, Math.round(routeQuote.durationSeconds / 60))} min` : ''} · quote valid for 15 minutes</p>}
              {coords && (
                <Button type="button" variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={() => setRouteRefresh((value) => value + 1)} disabled={routeLoading}>
                  {routeLoading ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                  Recalculate road route
                </Button>
              )}
                </>
              )}
            </CardContent>
          </Card>

          {livestockBasket ? <Card><CardContent className="space-y-2 p-4"><h2 className="font-semibold">{t('mp.livestock.payOnCollection')}</h2><p className="text-sm text-muted-foreground">{t('mp.livestock.reservationTerms')}</p></CardContent></Card> : <Card>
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
                className="grid grid-cols-1 gap-2 sm:grid-cols-2"
              >
                {methodOptions.filter(option => option.id === 'mpesa' ? directAllowed : hostedAllowed).map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={method === id}
                    onClick={() => setMethod(id)}
                    className={cn(
                      'flex min-h-touch items-center justify-center gap-2 rounded-tile border px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      method === id
                        ? 'border-brand-200 bg-brand-50 text-brand-700'
                        : 'border-border hover:bg-muted'
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden />
                    {label}
                  </button>
                ))}
              </div>

              {!directAllowed && !hostedAllowed && amountDuePreview > 0 && <p role="status" className="text-sm text-muted-foreground">{unavailableMessage}</p>}
              {hostedAllowed && method === 'paystack' && (
                <p className="text-xs text-muted-foreground">
                  {paystackOnly?'This collection order uses Paystack only. Pay by supported hosted M-PESA or card.':t('mp.checkout.paystackNote')}
                </p>
              )}

              {directAllowed && method === 'mpesa' && (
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
          </Card>}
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
                <div className="flex items-center justify-between gap-3">
                  <span className="min-w-0 text-muted-foreground">{t('mp.basket.subtotal')}</span>
                  <span className="tabular-nums">{formatMoney(subtotal, basket.currency)}</span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="min-w-0 text-muted-foreground">{fulfilmentMethod === 'COLLECTION' ? 'Collection' : t('mp.basket.delivery')}</span>
                  <span className="tabular-nums">
                    {fulfilmentMethod === 'COLLECTION' ? 'No charge' : deliveryFee == null ? (
                      <span className="text-xs text-muted-foreground">{t('mp.checkout.feePending')}</span>
                    ) : (
                      formatMoney(deliveryFee, basket.currency)
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 border-t border-border pt-2">
                  <span className="font-semibold">{t('mp.basket.total')}</span>
                  <span className="font-display text-lg font-bold tabular-nums" data-numeric>{formatMoney(total, basket.currency)}</span>
                </div>
                {livestockBasket ? <div className="rounded-md border bg-muted p-3 text-sm"><p className="font-semibold">{t('mp.livestock.nothingDue')}</p></div> : <div className="rounded-md border border-brand-200 bg-brand-50 px-3 py-3 text-xs text-brand-900">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="font-semibold">DairiQ wallet</p>
                      <p className="mt-0.5 text-brand-800">Available balance: {walletLoading ? 'Checking…' : formatMoney(walletBalance, basket.currency)}</p>
                    </div>
                    <Link href="/app/marketplace/wallet" className="font-medium underline underline-offset-2">View wallet</Link>
                  </div>
                  <label className="mt-3 flex cursor-pointer items-center gap-2 border-t border-brand-200 pt-3">
                    <input type="checkbox" checked={useWallet&&!paystackOnly} onChange={(event) => setUseWallet(event.target.checked)} disabled={paystackOnly || walletLoading || walletBalance <= 0} className="h-4 w-4 accent-current" />
                    <span className="font-semibold">{paystackOnly?'Full Paystack payment required':'Apply wallet balance to this order'}</span>
                  </label>
                  {walletPreview > 0 && <div className="mt-2 flex justify-between gap-2"><span>Wallet applied</span><strong>−{formatMoney(walletPreview, basket.currency)}</strong></div>}
                  <div className="mt-1 flex justify-between gap-2 border-t border-brand-200 pt-2 font-semibold"><span>Remaining to pay</span><strong>{formatMoney(amountDuePreview, basket.currency)}</strong></div>
                  {walletBalance > 0 && !useWallet && <p className="mt-1 text-brand-800">Your wallet balance will remain available for a future purchase.</p>}
                </div>}
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-tile border border-danger-500/25 bg-danger-50 px-3 py-2" role="alert">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger-600" aria-hidden />
                  <p className="text-xs text-danger-700">{error}</p>
                </div>
              )}

              <Button
                className="w-full"
                onClick={handlePlaceOrder}
                disabled={submitting || (livestockBasket && !collectionAddress) || (!livestockBasket && (!checkoutRouteKnown || (amountDuePreview > 0 && !methodAllowed))) || (fulfilmentMethod === 'DELIVERY' && (!selectedVehicle || vehicleOptionsLoading || !routeQuote))}
              >
                {submitting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                    {t('mp.checkout.placing')}
                  </>
                ) : (
                  <>
                    <ShoppingBasket className="mr-1.5 h-4 w-4" aria-hidden />
                    {t(livestockBasket ? 'mp.livestock.reserve' : 'mp.checkout.placeOrder')}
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
