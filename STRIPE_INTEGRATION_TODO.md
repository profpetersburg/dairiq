# Stripe Integration TODO

## Configured Parameters

These parameters were configured in Checkout Studio and are already set correctly in the Stripe Checkout Session creation call.

**Files containing these parameters:**
- [supabase/functions/stripe-checkout/index.ts](supabase/functions/stripe-checkout/index.ts)

| Parameter | Value |
|-----------|-------|
| ui_mode | hosted (SDK version 17.3.1 is below 21.0.0, so `hosted` is used instead of `hosted_page`) |
| billing_address_collection | auto |
| phone_number_collection | { enabled: false } |
| automatic_tax | { enabled: false } |
| allow_promotion_codes | false |
| submit_type | auto |

## Values to Replace

The following values are already set with real (non-placeholder) values and do not need changing:

**Files:**
- [supabase/functions/stripe-checkout/index.ts](supabase/functions/stripe-checkout/index.ts)

| Field | Current Value | Status |
|-------|--------------|--------|
| mode | "payment" | Real value — set to "payment" for one-time subscription charges. Change to "subscription" if you switch to Stripe recurring billing. |
| success_url | `{siteUrl}/app/settings?payment=success&session_id={CHECKOUT_SESSION_ID}` | Real value — redirects back to the Settings page after successful payment. |
| cancel_url | `{siteUrl}/app/settings?payment=cancelled` | Real value — redirects back to the Settings page if the customer cancels. |
| line_items | Dynamically built from the selected plan's price and currency | Real value — pulled from the `subscription_plans` database table. |

## Environment Variables

The following environment variables are used by the integration. They are already configured as Supabase Edge Function secrets:

| Variable | Purpose | Where to Get It |
|----------|---------|-----------------|
| `STRIPE_SECRET_KEY` | Stripe API secret key for creating checkout sessions | [Stripe Dashboard → API Keys](https://dashboard.stripe.com/apikeys) |
| `STRIPE_WEBHOOK_SECRET` | Verifies Stripe webhook signatures | [Stripe Dashboard → Webhooks](https://dashboard.stripe.com/webhooks) |
| `SITE_URL` | Base URL for success/cancel redirects | Your app's public URL |

## Setup and Next Steps

### 1. Configure the Stripe Webhook Endpoint

The `stripe-webhook` edge function handles payment confirmation. Without this, payments go through in Stripe but subscriptions won't activate automatically.

1. Go to [Stripe Dashboard → Webhooks](https://dashboard.stripe.com/webhooks)
2. Click **Add endpoint**
3. Set the URL to: `https://<your-supabase-project>.supabase.co/functions/v1/stripe-webhook`
4. Select these events:
   - `checkout.session.completed`
   - `checkout.session.expired`
   - `payment_intent.payment_failed`
5. Copy the **Signing secret** (starts with `whsec_`)
6. Add it as the `STRIPE_WEBHOOK_SECRET` edge function secret

### 2. How the Integration Works

1. User goes to **Settings → Subscription** in the app
2. Selects a paid plan, chooses **Card** as payment method, clicks **Pay with Card**
3. The `stripe-checkout` edge function creates a Stripe Checkout Session and returns the URL
4. The user is redirected to Stripe's hosted checkout page (where they enter card details securely)
5. After payment, Stripe redirects back to `/app/settings?payment=success`
6. Stripe also sends a `checkout.session.completed` webhook to `stripe-webhook`
7. The webhook calls `activate_stripe_subscription` to activate the subscription in the database

### 3. Testing

Use Stripe's test card numbers in test mode:
- **Successful payment:** `4242 4242 4242 4242`
- **Declined payment:** `4000 0000 0000 0002`
- Use any future expiry date and any 3-digit CVC

### 4. Switching to Recurring Subscriptions

Currently the integration uses `mode: "payment"` (one-time charges). If you want Stripe to handle automatic recurring billing:
- Change `mode` from `"payment"` to `"subscription"` in the checkout call
- Replace the `price_data` block with a Stripe Price ID: `price: "price_..."`
- Add `payment_method_collection: "always"` to the session params
- Update the webhook to handle `invoice.paid` events for recurring payments

### Resources
- [Stripe Support](https://support.stripe.com)
- [Stripe Documentation](https://docs.stripe.com/mcp)
