// Paystack Initialize Transaction returns the provider's HTTPS hosted checkout URL.
// Never navigate to an unrelated origin or a script URL.
export function hostedSubscriptionCheckoutUrl(value: unknown): string | null {
 if (typeof value !== 'string') return null;
 try {
  const url = new URL(value);
  return url.origin === 'https://checkout.paystack.com' && !url.username && !url.password && url.pathname.length > 1 ? url.href : null;
 } catch { return null; }
}

type PendingCheckout = { url: string; scope: string; paymentId: string; planId: string; billingCycle: 'monthly' | 'annual' };
type CheckoutContext = { scope: string; paymentId?: string; planId: string; billingCycle: 'monthly' | 'annual'; paystackEnabled: boolean; pending: boolean; eligible: boolean };
// The fallback must point to the existing checkout for the exact displayed
// transaction. It must never create a new attempt or surface after settlement.
export function pendingSubscriptionCheckoutUrl(checkout: PendingCheckout | null, context: CheckoutContext): string | null {
 return checkout && context.paystackEnabled && context.pending && context.eligible &&
  checkout.scope === context.scope && checkout.paymentId === context.paymentId &&
  checkout.planId === context.planId && checkout.billingCycle === context.billingCycle
  ? hostedSubscriptionCheckoutUrl(checkout.url) : null;
}
export type { PendingCheckout };
