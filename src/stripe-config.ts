export type StripeProduct = {
  id: string;
  priceId: string;
  name: string;
  description: string;
  price: number;
  currency: string;
  currencySymbol: string;
  mode: 'subscription' | 'payment';
  interval?: 'month' | 'year';
  tier: 'professional' | 'enterprise';
  badge?: string;
};

export const STRIPE_PRODUCTS: StripeProduct[] = [
  {
    id: 'prod_VMo00bPObwQJ95',
    priceId: 'price_1UM4OMJVzoZNfTXlChQtqAdh',
    name: 'DairiQ Professional',
    description: 'Perfect for growing farms. Unlimited milk records, health events, and breeding tracking with full analytics.',
    price: 2500,
    currency: 'kes',
    currencySymbol: 'KES',
    mode: 'subscription',
    interval: 'month',
    tier: 'professional',
  },
  {
    id: 'prod_VMoSH6t1PYibx7',
    priceId: 'price_1UM4pHJVzoZNfTXl848uE3dK',
    name: 'Professional Annual',
    description: 'All Professional features billed annually. Save over 20% compared to monthly billing.',
    price: 24000,
    currency: 'kes',
    currencySymbol: 'KES',
    mode: 'payment',
    interval: 'year',
    tier: 'professional',
    badge: 'Best Value',
  },
  {
    id: 'prod_VMo19oQj2np9rU',
    priceId: 'price_1UM4PEJVzoZNfTXluiZtlbDZ',
    name: 'DairiQ Enterprise',
    description: 'For large operations. Multi-farm management, advanced reporting, team access controls, and priority support.',
    price: 5500,
    currency: 'kes',
    currencySymbol: 'KES',
    mode: 'subscription',
    interval: 'month',
    tier: 'enterprise',
  },
  {
    id: 'prod_VMoS3tjmfQ5wwi',
    priceId: 'price_1UM4pvJVzoZNfTXlvLsjvQwe',
    name: 'Enterprise Annual',
    description: 'All Enterprise features billed annually. Maximum savings for large-scale dairy operations.',
    price: 60000,
    currency: 'kes',
    currencySymbol: 'KES',
    mode: 'subscription',
    interval: 'year',
    tier: 'enterprise',
    badge: 'Best Value',
  },
];

export function getProductByPriceId(priceId: string): StripeProduct | undefined {
  return STRIPE_PRODUCTS.find((p) => p.priceId === priceId);
}

export function formatPrice(price: number, currencySymbol: string): string {
  return `${currencySymbol} ${price.toLocaleString('en-KE')}`;
}