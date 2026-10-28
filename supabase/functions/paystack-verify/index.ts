import { createClient } from "npm:@supabase/supabase-js@2.58.0";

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
    const { reference, paymentId } = await req.json();

    if (!reference) {
      return new Response(
        JSON.stringify({ error: "Missing required field: reference" }),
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

    const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!paystackSecret) {
      return new Response(
        JSON.stringify({ error: "Paystack is not configured" }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Verify the transaction with Paystack
    const verifyResponse = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      {
        method: "GET",
        headers: {
          "Authorization": `Bearer ${paystackSecret}`,
          "Content-Type": "application/json",
        },
      },
    );

    const verifyData = await verifyResponse.json();

    if (!verifyResponse.ok || !verifyData.status) {
      return new Response(
        JSON.stringify({ status: "FAILED", message: verifyData.message || "Verification failed" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const txStatus = verifyData.data.status;
    const metadata = verifyData.data.metadata || {};

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    if (txStatus === "success") {
      const orgId = metadata.org_id;
      const planId = metadata.plan_id;
      const billingCycle = metadata.billing_cycle || "monthly";
      const refPaymentId = metadata.payment_id || paymentId;

      // Verify the paid amount and currency match our payment record
      // before activating — protects against amount tampering.
      if (refPaymentId) {
        const { data: payRecord } = await supabase
          .from("payments")
          .select("amount, currency, status")
          .eq("id", refPaymentId)
          .maybeSingle();

        if (!payRecord) {
          return new Response(
            JSON.stringify({ status: "FAILED", message: "Payment record not found" }),
            { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }

        const paidAmount = verifyData.data.amount;
        const paidCurrency = (verifyData.data.currency || "").toUpperCase();
        const expectedAmount = Math.round(Number(payRecord.amount) * 100);
        const expectedCurrency = (payRecord.currency || "KES").toUpperCase();

        if (paidAmount !== expectedAmount || paidCurrency !== expectedCurrency) {
          console.error(`[paystack-verify] Amount/currency mismatch: expected ${expectedAmount} ${expectedCurrency}, got ${paidAmount} ${paidCurrency}`);
          await supabase
            .from("payments")
            .update({
              status: "FAILED",
              failure_reason: `Amount or currency mismatch (expected ${expectedCurrency} ${expectedAmount / 100}, received ${paidCurrency} ${paidAmount / 100})`,
              updated_at: new Date().toISOString(),
            })
            .eq("id", refPaymentId);

          return new Response(
            JSON.stringify({ status: "FAILED", message: "Amount or currency mismatch" }),
            { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }

        if (payRecord.status === "COMPLETED") {
          // Already processed (e.g. webhook beat us to it) — don't double-activate
          return new Response(
            JSON.stringify({ status: "COMPLETED", reference }),
            { headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }
      }

      if (orgId && planId && refPaymentId) {
        const { error: rpcErr } = await supabase.rpc("activate_paystack_subscription", {
          p_org_id: orgId,
          p_plan_id: planId,
          p_billing_cycle: billingCycle,
          p_payment_id: refPaymentId,
          p_paystack_reference: reference,
        });

        if (rpcErr) {
          console.error("[paystack-verify] RPC error:", rpcErr.message);
        } else {
          // Send email receipt
          try {
            await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/send-payment-receipt`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
              },
              body: JSON.stringify({ paymentId: refPaymentId }),
            });
          } catch (e) {
            console.error("[paystack-verify] Receipt email failed:", e.message);
          }
        }
      }

      return new Response(
        JSON.stringify({ status: "COMPLETED", reference }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    } else if (txStatus === "failed" || txStatus === "abandoned") {
      await supabase
        .from("payments")
        .update({
          status: "FAILED",
          failure_reason: txStatus === "abandoned" ? "Payment was abandoned" : "Payment failed",
          updated_at: new Date().toISOString(),
        })
        .eq("paystack_reference", reference)
        .eq("status", "PENDING");

      return new Response(
        JSON.stringify({ status: "FAILED", reference }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    } else {
      return new Response(
        JSON.stringify({ status: "PENDING", reference }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
  } catch (err) {
    console.error("[paystack-verify] Error:", err.message);
    return new Response(
      JSON.stringify({ error: "An unexpected error occurred" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
