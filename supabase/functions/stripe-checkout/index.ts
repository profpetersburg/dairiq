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

  try {
    const { orgId, planId, billingCycle } = await req.json();

    if (!orgId || !planId) {
      return new Response(
        JSON.stringify({ error: "Missing required fields: orgId, planId" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return new Response(
        JSON.stringify({ error: "Authentication required" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );

    const { data: { user }, error: userErr } = await userClient.auth.getUser();
    if (userErr || !user) {
      return new Response(
        JSON.stringify({ error: "Invalid or expired session" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const { data: membership } = await userClient
      .from("org_memberships")
      .select("role, status")
      .eq("org_id", orgId)
      .eq("user_id", user.id)
      .eq("status", "ACTIVE")
      .maybeSingle();

    if (!membership) {
      return new Response(
        JSON.stringify({ error: "You do not have access to this organisation" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: plan, error: planErr } = await supabase
      .from("subscription_plans")
      .select("id, name, monthly_price, annual_price, currency, is_active")
      .eq("id", planId)
      .eq("is_active", true)
      .maybeSingle();

    if (planErr || !plan) {
      return new Response(
        JSON.stringify({ error: "Selected plan is not available" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const verifiedAmount = billingCycle === "annual"
      ? Number(plan.annual_price)
      : Number(plan.monthly_price);

    if (verifiedAmount === 0) {
      return new Response(
        JSON.stringify({ error: "Free plans do not require card payment" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Create pending payment record
    const { data: payment, error: paymentErr } = await supabase
      .from("payments")
      .insert({
        org_id: orgId,
        user_id: user.id,
        amount: verifiedAmount,
        currency: plan.currency || "KES",
        payment_method: "card",
        provider: "stripe",
        status: "PENDING",
        billing_cycle: billingCycle || "monthly",
        plan_id: planId,
      })
      .select("id")
      .single();

    if (paymentErr) {
      console.error("[stripe-checkout] Failed to create payment:", paymentErr.message);
      return new Response(
        JSON.stringify({ error: "Failed to initiate payment" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const stripeSecret = Deno.env.get("STRIPE_SECRET_KEY");
    if (!stripeSecret) {
      await supabase.from("payments").update({ status: "FAILED", failure_reason: "Stripe not configured", updated_at: new Date().toISOString() }).eq("id", payment.id);
      return new Response(
        JSON.stringify({ error: "Card payments are not configured. Please contact support." }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const stripe = new Stripe(stripeSecret);

    const rawSiteUrl = Deno.env.get("SITE_URL") || "https://dairiq.com";
    const siteUrl = rawSiteUrl.startsWith("http") ? rawSiteUrl : `https://${rawSiteUrl}`;

    // Get or create Stripe customer for this org
    const { data: org } = await supabase
      .from("organisations")
      .select("stripe_customer_id, name")
      .eq("id", orgId)
      .maybeSingle();

    let customerId = org?.stripe_customer_id;

    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email || undefined,
        name: org?.name || "DairiQ Customer",
        metadata: { org_id: orgId },
      });
      customerId = customer.id;
      await supabase
        .from("organisations")
        .update({ stripe_customer_id: customerId })
        .eq("id", orgId);
    }

    // Stripe requires amounts in the smallest currency unit (e.g. cents).
    // Most currencies have 2 decimal places (multiply by 100). Only a few
    // are zero-decimal in Stripe (JPY, VND, KRW, UGX, RWF, etc.). KES is NOT
    // zero-decimal — Stripe treats it as 2-decimal, so 2500 KES → 250000.
    const zeroDecimalCurrencies = ["JPY", "VND", "KRW", "UGX", "RWF", "BIF", "CLP", "DJF", "GNF", "KMF", "MGA", "PYG", "VUV", "XAF", "XOF", "XPF"];
    const stripeAmount = zeroDecimalCurrencies.includes((plan.currency || "KES").toUpperCase())
      ? Math.round(verifiedAmount)
      : Math.round(verifiedAmount * 100);

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer: customerId,
      billing_address_collection: "auto",
      phone_number_collection: { enabled: false },
      automatic_tax: { enabled: false },
      allow_promotion_codes: false,
      submit_type: "auto",
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: (plan.currency || "KES").toLowerCase(),
            unit_amount: stripeAmount,
            product_data: {
              name: `DairiQ ${plan.name} — ${billingCycle === "annual" ? "Annual" : "Monthly"}`,
              description: `Subscription: ${plan.name} (${billingCycle})`,
            },
          },
        },
      ],
      metadata: {
        org_id: orgId,
        plan_id: planId,
        billing_cycle: billingCycle || "monthly",
        payment_id: payment.id,
        user_id: user.id,
      },
      client_reference_id: payment.id,
      success_url: `${siteUrl}/app/settings?payment=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${siteUrl}/app/settings?payment=cancelled`,
    });

    // Store the Stripe session ID on the payment record
    await supabase
      .from("payments")
      .update({
        stripe_session_id: session.id,
        provider_ref: session.id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", payment.id);

    return new Response(
      JSON.stringify({
        paymentId: payment.id,
        url: session.url,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    console.error("[stripe-checkout] Error:", err.message);
    return new Response(
      JSON.stringify({ error: "An unexpected error occurred. Please try again." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
