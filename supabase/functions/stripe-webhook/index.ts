import { createClient } from "npm:@supabase/supabase-js@2.58.0";
import Stripe from "npm:stripe@17.3.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  const stripeSecret = Deno.env.get("STRIPE_SECRET_KEY");
  if (!stripeSecret) {
    return new Response(
      JSON.stringify({ error: "Stripe not configured" }),
      { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  const stripe = new Stripe(stripeSecret);

  const sig = req.headers.get("stripe-signature");
  if (!sig) {
    return new Response(
      JSON.stringify({ error: "Missing stripe-signature header" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  const webhookSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
  if (!webhookSecret) {
    return new Response(
      JSON.stringify({ error: "Webhook secret not configured" }),
      { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  let event: Stripe.Event;
  const body = await req.text();

  try {
    event = await stripe.webhooks.constructEventAsync(body, sig, webhookSecret);
  } catch (err) {
    console.error("[stripe-webhook] Signature verification failed:", err.message);
    return new Response(
      JSON.stringify({ error: `Webhook signature verification failed: ${err.message}` }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        const paymentId = session.client_reference_id || session.metadata?.payment_id;
        const orgId = session.metadata?.org_id;
        const planId = session.metadata?.plan_id;
        const billingCycle = session.metadata?.billing_cycle || "monthly";
        const action = session.metadata?.action;

        // Setup mode sessions are for adding cards — no payment to process
        if (action === "add_card" || session.mode === "setup") {
          console.log("[stripe-webhook] Card setup completed for org:", orgId);
          break;
        }

        if (!paymentId || !orgId || !planId) {
          console.error("[stripe-webhook] Missing metadata in session", session.id);
          break;
        }

        const paymentIntentId = session.payment_intent as string;

        // Update payment with Stripe payment intent ID
        await supabase
          .from("payments")
          .update({
            stripe_payment_intent_id: paymentIntentId,
            provider_ref: session.id,
            updated_at: new Date().toISOString(),
          })
          .eq("id", paymentId);

        // Activate the subscription
        const { data: result, error: rpcErr } = await supabase.rpc("activate_stripe_subscription", {
          p_org_id: orgId,
          p_plan_id: planId,
          p_billing_cycle: billingCycle,
          p_payment_id: paymentId,
          p_stripe_payment_intent: paymentIntentId,
        });

        if (rpcErr) {
          console.error("[stripe-webhook] RPC error:", rpcErr.message);
        } else {
          console.log("[stripe-webhook] Subscription activated:", JSON.stringify(result));
        }
        break;
      }

      case "checkout.session.expired": {
        const session = event.data.object as Stripe.Checkout.Session;
        const paymentId = session.client_reference_id || session.metadata?.payment_id;
        if (paymentId) {
          await supabase
            .from("payments")
            .update({ status: "CANCELLED", failure_reason: "Checkout session expired", updated_at: new Date().toISOString() })
            .eq("id", paymentId)
            .eq("status", "PENDING");
        }
        break;
      }

      case "payment_intent.payment_failed": {
        const intent = event.data.object as Stripe.PaymentIntent;
        await supabase
          .from("payments")
          .update({ status: "FAILED", failure_reason: "Payment intent failed", updated_at: new Date().toISOString() })
          .eq("stripe_payment_intent_id", intent.id)
          .eq("status", "PENDING");
        break;
      }

      default:
        // Unhandled event — log but don't error
        console.log(`[stripe-webhook] Unhandled event type: ${event.type}`);
    }

    return new Response(JSON.stringify({ received: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("[stripe-webhook] Error processing event:", err.message);
    return new Response(
      JSON.stringify({ error: "Failed to process webhook" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
