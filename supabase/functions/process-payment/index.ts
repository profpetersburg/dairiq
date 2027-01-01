import { createClient } from "npm:@supabase/supabase-js@2.58.0";
import { recoverSubscriptionSwitch, checking } from "../_shared/paystack-switch-recovery.ts";
import { collectionProviderBlock } from "../_shared/payment-provider-controls.ts";
import { buildMpesaCallbackUrl } from "../_shared/mpesa-callback-url.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function normalisePhone(phone: string): string | null {
  let p = phone.replace(/\s/g, "").replace(/^\+/, "");
  if (p.startsWith("254")) {
    // already correct
  } else if (p.startsWith("0")) {
    p = "254" + p.slice(1);
  } else if (p.startsWith("7") && p.length === 9) {
    p = "254" + p;
  } else {
    return null;
  }
  if (!/^2547\d{8}$/.test(p)) return null;
  return p;
}

async function sendSms(phone: string, message: string, reference: string) {
  try {
    const smsUrl = `${Deno.env.get("SUPABASE_URL")}/functions/v1/send-sms`;
    await fetch(smsUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
      },
      body: JSON.stringify({ phone_number: phone, message, reference }),
    });
  } catch (e) {
    console.error("[process-payment] SMS send failed:", (e as Error).message);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const { orgId, planId, billingCycle, phone, action } = await req.json();
    const checkOnly = action === "check_previous";

    if (!orgId || (!checkOnly && (!planId || !phone))) {
      return new Response(
        JSON.stringify({ error: "Missing required fields: orgId, planId, phone" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Authenticate the caller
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

    // Check org membership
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

    // Validate phone number
    const formattedPhone = checkOnly ? "" : (normalisePhone(phone) || "");
    if (!checkOnly && !formattedPhone) {
      return new Response(
        JSON.stringify({ error: "Invalid phone number. Please enter a valid Safaricom number (e.g. 0712345678)." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Service role client for privileged operations
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const recovery = await recoverSubscriptionSwitch(supabase, orgId, Deno.env.get("PAYSTACK_SECRET_KEY"));
    if (checkOnly || recovery.status !== "READY") return new Response(JSON.stringify(recovery), {
      status: recovery.status === "PREVIOUS_PAYMENT_CHECKING" ? 409 : 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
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

    const providerBlock = await collectionProviderBlock(supabase, "mpesa");
    if (providerBlock) return new Response(JSON.stringify(providerBlock.body), {
      status: providerBlock.status, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

    // Re-read the plan price from the database — never trust client-supplied amount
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
    const verifiedCurrency = plan.currency || "KES";

    if (verifiedAmount === 0) {
      return new Response(
        JSON.stringify({ error: "Free plans do not require M-Pesa payment" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Check for existing PENDING payment for this org that hasn't expired (prevent duplicates)
    const { data: existingPending } = await supabase
      .from("payments")
      .select("id, created_at")
      .eq("org_id", orgId)
      .eq("status", "PENDING")
      .eq("payment_method", "mpesa")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingPending) {
      const ageMin = (Date.now() - new Date(existingPending.created_at).getTime()) / 60000;
      if (ageMin < 3 || (await supabase.from("platform_payment_provider_settings").select("paystack_enabled").eq("id",true).single()).data?.paystack_enabled !== true) {
        return new Response(
          JSON.stringify({
            error: "You have a pending M-Pesa payment. Please complete or cancel it before starting a new one.",
            paymentId: existingPending.id,
          }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      // Expire the old pending payment
      await supabase
        .from("payments")
        .update({ status: "FAILED", failure_reason: "Timed out — new payment initiated", updated_at: new Date().toISOString() })
        .eq("id", existingPending.id);
    }

    // Create a pending payment record
    const { data: payment, error: paymentErr } = await supabase
      .from("payments")
      .insert({
        org_id: orgId,
        user_id: user.id,
        amount: verifiedAmount,
        currency: verifiedCurrency,
        payment_method: "mpesa",
        provider: "mpesa",
        phone: formattedPhone,
        status: "PENDING",
        billing_cycle: billingCycle || "monthly",
        plan_id: planId,
      })
      .select("id")
      .single();

    if (paymentErr) {
      console.error("[process-payment] Failed to create payment:", paymentErr.message);
      if (["P0001","22023","23505"].includes(paymentErr.code)) {
        const latest=await recoverSubscriptionSwitch(supabase,orgId,Deno.env.get("PAYSTACK_SECRET_KEY"));
        return new Response(JSON.stringify(latest.status==="READY"?checking():latest),{status:latest.status==="COMPLETED"?200:409,headers:{...corsHeaders,"Content-Type":"application/json"}});
      }
      return new Response(
        JSON.stringify({ error: "Failed to initiate payment" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // M-Pesa credentials
    const mpesaConsumerKey = Deno.env.get("MPESA_CONSUMER_KEY");
    const mpesaConsumerSecret = Deno.env.get("MPESA_CONSUMER_SECRET");
    const mpesaPasskey = Deno.env.get("MPESA_PASSKEY");
    const mpesaShortcode = Deno.env.get("MPESA_SHORTCODE");
    const mpesaEnv = Deno.env.get("MPESA_ENV") || "sandbox";

    if (mpesaEnv !== "sandbox") {
      await supabase.from("payments").update({
        status: "FAILED",
        failure_reason: "Staging M-Pesa checkout is restricted to Daraja sandbox",
        updated_at: new Date().toISOString(),
      }).eq("id", payment.id);
      return new Response(
        JSON.stringify({ paymentId: payment.id, status: "FAILED", message: "M-Pesa checkout is restricted to sandbox in this environment." }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    if (!mpesaConsumerKey || !mpesaConsumerSecret || !mpesaPasskey || !mpesaShortcode) {
      console.error("[process-payment] M-Pesa credentials not configured");
      await supabase
        .from("payments")
        .update({ status: "FAILED", failure_reason: "M-Pesa not configured", updated_at: new Date().toISOString() })
        .eq("id", payment.id);

      return new Response(
        JSON.stringify({
          paymentId: payment.id,
          status: "FAILED",
          message: "M-Pesa is not fully configured yet. Please contact the platform admin to complete setup.",
        }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Obtain Daraja OAuth token
    const authUrl = "https://sandbox.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials";
    const auth = btoa(`${mpesaConsumerKey}:${mpesaConsumerSecret}`);

    console.log("[process-payment] Fetching Daraja OAuth token for payment", payment.id);

    const tokenRes = await fetch(authUrl, {
      headers: { Authorization: `Basic ${auth}` },
    });
    const tokenData = await tokenRes.json();
    const accessToken = tokenData.access_token;

    if (!accessToken) {
      console.error("[process-payment] Daraja auth failed:", JSON.stringify(tokenData));
      await supabase
        .from("payments")
        .update({ status: "FAILED", failure_reason: "Daraja authentication failed", updated_at: new Date().toISOString() })
        .eq("id", payment.id);

      return new Response(
        JSON.stringify({
          paymentId: payment.id,
          status: "FAILED",
          message: "Payment service authentication failed. Please try again later.",
        }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Generate timestamp and password
    const timestamp = new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);
    const password = btoa(`${mpesaShortcode}${mpesaPasskey}${timestamp}`);

    // STK Push request
    const stkUrl = "https://sandbox.safaricom.co.ke/mpesa/stkpush/v1/processrequest";

    const callbackUrl = buildMpesaCallbackUrl(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("MPESA_CALLBACK_SECRET"),
    );

    // Re-read after OAuth and immediately before sending the new STK. A
    // concurrent Paystack callback may have settled the previous attempt.
    const beforeStk = await recoverSubscriptionSwitch(supabase, orgId, Deno.env.get("PAYSTACK_SECRET_KEY"));
    if (beforeStk.status !== "READY") {
      await supabase.from("payments").update({status:"FAILED",failure_reason:"New collection not sent: previous payment awaiting confirmation",updated_at:new Date().toISOString()}).eq("id",payment.id).eq("status","PENDING");
      return new Response(JSON.stringify(beforeStk), {status:beforeStk.status==="COMPLETED"?200:409,headers:{...corsHeaders,"Content-Type":"application/json"}});
    }
    console.log("[process-payment] Sending STK Push for payment", payment.id);

    const stkRes = await fetch(stkUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        BusinessShortCode: mpesaShortcode,
        Password: password,
        Timestamp: timestamp,
        TransactionType: "CustomerPayBillOnline",
        Amount: Math.round(verifiedAmount),
        PartyA: formattedPhone,
        PartyB: mpesaShortcode,
        PhoneNumber: formattedPhone,
        CallBackURL: callbackUrl,
        AccountReference: "Dairiq",
        TransactionDesc: `Subscription: ${plan.name} (${billingCycle})`,
      }),
    });

    const stkData = await stkRes.json();

    if (stkData.ResponseCode === "0") {
      // Store CheckoutRequestID and MerchantRequestID
      await supabase
        .from("payments")
        .update({
          provider_ref: stkData.CheckoutRequestID,
          checkout_request_id: stkData.CheckoutRequestID,
          merchant_request_id: stkData.MerchantRequestID,
          updated_at: new Date().toISOString(),
        })
        .eq("id", payment.id);

      console.log("[process-payment] STK Push sent. CheckoutRequestID:", stkData.CheckoutRequestID, "MerchantRequestID:", stkData.MerchantRequestID);

      // Send SMS payment prompt
      const smsMessage = `Dairiq: You are about to pay KES ${Math.round(verifiedAmount)} for your Dairiq ${plan.name} subscription. Please check your phone for the M-Pesa payment prompt and enter your M-Pesa PIN to complete payment.`;
      await sendSms(formattedPhone, smsMessage, payment.id);

      return new Response(
        JSON.stringify({
          paymentId: payment.id,
          status: "STK_SENT",
          checkoutRequestId: stkData.CheckoutRequestID,
          message: "Payment request sent. Check your phone and enter your M-Pesa PIN to complete the payment.",
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    } else {
      await supabase
        .from("payments")
        .update({
          status: "FAILED",
          failure_reason: stkData.errorMessage || stkData.ResponseDescription,
          result_description: stkData.ResponseDescription,
          updated_at: new Date().toISOString(),
        })
        .eq("id", payment.id);

      console.error("[process-payment] STK Push failed:", JSON.stringify(stkData));

      return new Response(
        JSON.stringify({
          paymentId: payment.id,
          status: "FAILED",
          message: stkData.errorMessage || stkData.ResponseDescription || "M-Pesa request failed. Please try again.",
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
  } catch (err) {
    console.error("[process-payment] Error:", (err as Error).message);
    return new Response(
      JSON.stringify({ error: "An unexpected error occurred. Please try again." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
