import { createClient } from "npm:@supabase/supabase-js@2.58.0";
import { recoverSubscriptionSwitch } from "../_shared/paystack-switch-recovery.ts";
import { collectionProviderBlock } from "../_shared/payment-provider-controls.ts";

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
    const { orgId, planId, billingCycle, callbackUrl } = await req.json();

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

    // The caller's role and organisation-wide active herd must qualify before starting provider checkout.
    if (!['monthly','annual'].includes(String(billingCycle))) {
      return new Response(JSON.stringify({error:'Select a valid billing cycle.'}), {status:400,headers:{...corsHeaders,'Content-Type':'application/json'}});
    }
    const {data:eligibility,error:eligibilityError}=await userClient.rpc('subscription_plan_eligibility', {
      p_org_id:orgId,p_plan_id:planId,p_billing_cycle:billingCycle,
    });
    if (eligibilityError || eligibility?.eligible !== true || eligibility?.action !== 'activate') {
      return new Response(JSON.stringify({error:eligibilityError ? 'Could not verify plan eligibility. Please retry.' : eligibility?.error || 'Schedule this downgrade for the end of your paid period.'}), {status:eligibilityError?503:409,headers:{...corsHeaders,'Content-Type':'application/json'}});
    }

    const providerBlock = await collectionProviderBlock(supabase, "paystack");
    if (providerBlock) return new Response(JSON.stringify(providerBlock.body), {
      status: providerBlock.status, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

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
        JSON.stringify({ error: "Free plans do not require payment" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Reconcile an open previous attempt rather than creating a second charge.
    const recovery = await recoverSubscriptionSwitch(supabase, orgId, Deno.env.get("PAYSTACK_SECRET_KEY"));
    if (recovery.status !== "READY") return new Response(JSON.stringify(recovery), {
      status: recovery.status === "PREVIOUS_PAYMENT_CHECKING" ? 409 : 200,
      headers: {...corsHeaders,"Content-Type":"application/json"},
    });

    const paymentId = crypto.randomUUID();
    const reference = `dairiq_${paymentId}_${Date.now()}`;
    // Persist the reference before contacting Paystack so a lost response or
    // an early webhook is still recoverable from a fresh session.
    // Create pending payment record
    const { data: payment, error: paymentErr } = await supabase
      .from("payments")
      .insert({
        id: paymentId,
        paystack_reference: reference,
        provider_ref: reference,
        org_id: orgId,
        user_id: user.id,
        amount: verifiedAmount,
        currency: plan.currency || "KES",
        payment_method: "card",
        provider: "paystack",
        status: "PENDING",
        billing_cycle: billingCycle || "monthly",
        plan_id: planId,
      })
      .select("id")
      .single();

    if (paymentErr) {
      console.error("[paystack-checkout] Failed to create payment:", paymentErr.message);
      return new Response(
        JSON.stringify({ error: "Failed to initiate payment" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!paystackSecret) {
      await supabase.from("payments").update({ status: "FAILED", failure_reason: "Paystack not configured", updated_at: new Date().toISOString() }).eq("id", payment.id);
      return new Response(
        JSON.stringify({ error: "Paystack payments are not configured. Please contact support." }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Use client-provided callback URL so redirects work in any environment
    // (production, preview, Bolt). Fall back to SITE_URL env var.
    const siteUrl = callbackUrl || ((() => {
      const raw = Deno.env.get("SITE_URL") || "https://dairiq.com";
      return raw.startsWith("http") ? raw : `https://${raw}`;
    })());

    // Paystack requires amounts in the smallest currency unit (kobo for NGN, cents for others).
    // Most currencies have 2 decimal places (multiply by 100).
    const paystackAmount = Math.round(verifiedAmount * 100);

    const { data: org } = await supabase
      .from("organisations")
      .select("name")
      .eq("id", orgId)
      .maybeSingle();

    const planName = plan.name || "Subscription";
    const cycleLabel = billingCycle === "annual" ? "Annual" : "Monthly";

    const checkoutResponse = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${paystackSecret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email: user.email,
        amount: paystackAmount,
        currency: (plan.currency || "KES").toUpperCase(),
        reference,
        // Only card and mobile money (M-PESA in Kenya; other enabled
        // mobile-money networks may be available). Excludes Apple Pay.
        channels: ["card", "mobile_money"],
        callback_url: `${siteUrl}/app/settings?payment=success&reference=${reference}&pid=${payment.id}`,
        metadata: {
          cancel_action: `${siteUrl}/app/settings?payment=cancelled&reference=${reference}&pid=${payment.id}`,
          org_id: orgId,
          plan_id: planId,
          billing_cycle: billingCycle || "monthly",
          payment_id: payment.id,
          user_id: user.id,
          plan_name: planName,
          cycle_label: cycleLabel,
          custom_fields: [
            { display_name: "Plan", variable_name: "plan", value: planName },
            { display_name: "Billing Cycle", variable_name: "billing_cycle", value: cycleLabel },
          ],
        },
      }),
    });

    const checkoutData = await checkoutResponse.json();

    if (!checkoutResponse.ok || !checkoutData.status) {
      console.error("[paystack-checkout] Paystack error:", JSON.stringify(checkoutData));
      await supabase.from("payments").update({
        failure_reason: "Paystack initialization response not confirmed; check previous payment before retrying",
        updated_at: new Date().toISOString(),
      }).eq("id", payment.id).eq("status","PENDING");

      return new Response(
        JSON.stringify({ status:"PREVIOUS_PAYMENT_CHECKING", message:"We’re checking your previous payment" }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Store the Paystack reference and access code on the payment record
    await supabase
      .from("payments")
      .update({
        paystack_reference: reference,
        paystack_access_code: checkoutData.data.access_code,
        provider_ref: reference,
        updated_at: new Date().toISOString(),
      })
      .eq("id", payment.id);

    return new Response(
      JSON.stringify({
        paymentId: payment.id,
        reference,
        accessCode: checkoutData.data.access_code,
        url: checkoutData.data.authorization_url,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    console.error("[paystack-checkout] Error:", (err as Error).message);
    return new Response(
      JSON.stringify({ error: "An unexpected error occurred. Please try again." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
