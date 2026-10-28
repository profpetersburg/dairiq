# Paystack Integration TODO

## Environment Variables

The following environment variables are used by the integration. They must be configured as Supabase Edge Function secrets:

| Variable | Purpose | Where to Get It |
|----------|---------|-----------------|
| `PAYSTACK_SECRET_KEY` | Paystack API secret key for initializing transactions | [Paystack Dashboard → Settings → API Keys & Webhooks](https://dashboard.paystack.com/settings/developers) |
| `SITE_URL` | Base URL for success/cancel redirects | Your app's public URL |

## Setup and Next Steps

### 1. Configure the Paystack Webhook Endpoint

The `paystack-webhook` edge function handles payment confirmation. Without this, payments go through in Paystack but subscriptions won't activate automatically.

1. Go to [Paystack Dashboard → Settings → API Keys & Webhooks](https://dashboard.paystack.com/settings/developers)
2. Click **Add Endpoint**
3. Set the URL to: `https://<your-supabase-project>.supabase.co/functions/v1/paystack-webhook`
4. Select these events:
   - `charge.success`
   - `charge.failed`
5. Copy the **Signing secret**
6. Add it as the `PAYSTACK_SECRET_KEY` edge function secret (if not already set)

### 2. How the Integration Works

1. User goes to **Settings → Subscription** in the app
2. Selects a paid plan, chooses **Card** as payment method, clicks **Pay with Card**
3. The `paystack-checkout` edge function initializes a Paystack transaction and returns the authorization URL
4. The user is redirected to Paystack's hosted checkout page (where they enter card details securely)
5. After payment, Paystack redirects back to `/app/settings?payment=success`
6. Paystack also sends a `charge.success` webhook to `paystack-webhook`
7. The webhook calls `activate_paystack_subscription` to activate the subscription in the database

### 3. Testing

Use Paystack's test card numbers in test mode:
- **Successful payment:** `4084 0840 8408 4081`
- **Declined payment:** `4084 0840 8408 4081` (with wrong expiry/CVC)
- Use any future expiry date and any 3-digit CVC

### Resources
- [Paystack Documentation](https://paystack.com/docs)
- [Paystack API Reference](https://paystack.com/docs/api)
