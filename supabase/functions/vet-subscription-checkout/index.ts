import { createClient } from "npm:@supabase/supabase-js@2.58.0";
import { collectionProviderBlock } from "../_shared/payment-provider-controls.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Authentication required" }, 401);

    const body = await req.json();
    const accountType = body?.accountType;
    const billingCycle = body?.billingCycle;
    const clinicId = body?.clinicId ?? null;
    if (!["INDIVIDUAL", "CLINIC"].includes(accountType) || !["monthly", "annual"].includes(billingCycle)) {
      return json({ error: "Choose a valid veterinary account and billing cycle" }, 400);
    }
    if (accountType === "CLINIC" && typeof clinicId !== "string") {
      return json({ error: "Select a clinic to continue" }, 400);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!supabaseUrl || !anonKey || !serviceKey || !paystackSecret) {
      return json({ error: "Veterinary subscriptions are not configured" }, 503);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return json({ error: "Invalid or expired session" }, 401);

    const admin = createClient(supabaseUrl, serviceKey);
    const providerBlock = await collectionProviderBlock(admin, "paystack");
    if (providerBlock) return json(providerBlock.body, providerBlock.status);
    let accountQuery = admin.from("vet_billing_accounts").select("id, account_type, owner_user_id, clinic_id, status");
    let account;
    if (accountType === "INDIVIDUAL") {
      const { data: profile, error: profileError } = await userClient
        .from("veterinarian_profiles")
        .select("user_id, verification_status")
        .eq("user_id", user.id)
        .maybeSingle();
      if (profileError || profile?.verification_status !== "APPROVED") {
        return json({ error: "An approved veterinarian profile is required for an individual subscription" }, 403);
      }
      const { data } = await accountQuery.eq("account_type", "INDIVIDUAL").eq("owner_user_id", user.id).maybeSingle();
      account = data;
      if (!account) {
        const { data: created, error } = await admin.from("vet_billing_accounts")
          .insert({ account_type: "INDIVIDUAL", owner_user_id: user.id })
          .select("id, account_type, owner_user_id, clinic_id, status")
          .single();
        if (error) {
          const { data: raced } = await admin.from("vet_billing_accounts")
            .select("id, account_type, owner_user_id, clinic_id, status")
            .eq("account_type", "INDIVIDUAL").eq("owner_user_id", user.id).maybeSingle();
          if (!raced) throw error;
          account = raced;
        } else account = created;
      }
    } else {
      const { data: membership, error: membershipError } = await userClient
        .from("vet_clinic_memberships")
        .select("clinic_id, role, status")
        .eq("clinic_id", clinicId)
        .eq("user_id", user.id)
        .eq("status", "ACTIVE")
        .maybeSingle();
      if (membershipError || !membership || !["OWNER", "CLINIC_ADMIN"].includes(membership.role)) {
        return json({ error: "Only an active clinic owner or administrator can manage clinic billing" }, 403);
      }
      const { data: clinic, error: clinicError } = await userClient
        .from("vet_clinics")
        .select("id, status")
        .eq("id", clinicId)
        .maybeSingle();
      if (clinicError || clinic?.status !== "ACTIVE") {
        return json({ error: "The clinic must be approved and active before subscribing" }, 409);
      }
      const { data } = await accountQuery.eq("account_type", "CLINIC").eq("clinic_id", clinicId).maybeSingle();
      account = data;
      if (!account) {
        const { data: created, error } = await admin.from("vet_billing_accounts")
          .insert({ account_type: "CLINIC", clinic_id: clinicId })
          .select("id, account_type, owner_user_id, clinic_id, status")
          .single();
        if (error) {
          const { data: raced } = await admin.from("vet_billing_accounts")
            .select("id, account_type, owner_user_id, clinic_id, status")
            .eq("account_type", "CLINIC").eq("clinic_id", clinicId).maybeSingle();
          if (!raced) throw error;
          account = raced;
        } else account = created;
      }
    }

    if (!account || account.status !== "ACTIVE") return json({ error: "This veterinary billing account is unavailable" }, 409);

    const { data: settings, error: settingsError } = await admin
      .from("vet_platform_settings")
      .select("currency, individual_monthly_fee, individual_annual_fee, clinic_monthly_fee, clinic_annual_fee")
      .eq("id", 1).single();
    if (settingsError || !settings) throw new Error("Veterinary subscription pricing is unavailable");

    const amount = Number(accountType === "INDIVIDUAL"
      ? (billingCycle === "annual" ? settings.individual_annual_fee : settings.individual_monthly_fee)
      : (billingCycle === "annual" ? settings.clinic_annual_fee : settings.clinic_monthly_fee));
    const currency = String(settings.currency).toUpperCase();
    if (!Number.isFinite(amount) || amount <= 0) {
      return json({ error: "This subscription price is not configured yet. Please contact DairiQ support." }, 409);
    }

    let { data: subscription } = await admin.from("vet_subscriptions")
      .select("*").eq("billing_account_id", account.id).maybeSingle();
    if (subscription?.status === "ACTIVE" && subscription.paid_through_at && new Date(subscription.paid_through_at) > new Date()) {
      return json({ error: "This subscription is already active", paidThroughAt: subscription.paid_through_at }, 409);
    }
    if (!subscription) {
      const { data: created, error } = await admin.from("vet_subscriptions")
        .insert({
          billing_account_id: account.id,
          status: "PAST_DUE",
          billing_cycle: billingCycle,
          currency,
          amount,
        }).select("*").single();
      if (error) throw error;
      subscription = created;
    } else {
      const { data: updated, error } = await admin.from("vet_subscriptions")
        .update({ billing_cycle: billingCycle, currency, amount, updated_at: new Date().toISOString() })
        .eq("id", subscription.id)
        .select("*").single();
      if (error) throw error;
      subscription = updated;
    }

    const { data: pending } = await admin.from("vet_payment_transactions")
      .select("id")
      .eq("subscription_id", subscription.id)
      .eq("status", "PENDING")
      .maybeSingle();
    if (pending) return json({ error: "A subscription payment is already pending. Complete it or contact support before starting another attempt." }, 409);

    const transactionId = crypto.randomUUID();
    const reference = `dairiq_vet_sub_${transactionId.replaceAll("-", "")}`;
    const { error: paymentInsertError } = await admin.from("vet_payment_transactions").insert({
      id: transactionId,
      subscription_id: subscription.id,
      provider: "PAYSTACK",
      provider_reference: reference,
      amount,
      currency,
      status: "PENDING",
    });
    if (paymentInsertError) throw paymentInsertError;

    const siteUrl = (Deno.env.get("SITE_URL") || "https://dairiq.com").replace(/\/$/, "");
    const response = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${paystackSecret}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        email: user.email,
        amount: Math.round(amount * 100),
        currency,
        reference,
        callback_url: `${siteUrl}/app/vet/billing?vet_subscription=success&reference=${encodeURIComponent(reference)}`,
        metadata: {
          kind: "vet_subscription",
          vet_transaction_id: transactionId,
          vet_subscription_id: subscription.id,
          vet_billing_account_id: account.id,
          payer_user_id: user.id,
          account_type: accountType,
          billing_cycle: billingCycle,
        },
      }),
    });

    const checkout = await response.json();
    if (!response.ok || !checkout?.status || !checkout?.data?.authorization_url) {
      await admin.from("vet_payment_transactions").update({ status: "FAILED", provider_payload: checkout }).eq("id", transactionId);
      return json({ error: checkout?.message || "Paystack could not initialise this subscription payment" }, 502);
    }

    return json({
      transactionId,
      reference,
      authorizationUrl: checkout.data.authorization_url,
      amount,
      currency,
      billingCycle,
    });
  } catch (error) {
    console.error("[vet-subscription-checkout] Unexpected error:", error);
    return json({ error: "Unable to start subscription payment. Please try again." }, 500);
  }
});
