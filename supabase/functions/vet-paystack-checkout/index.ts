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

    const { invoiceId } = await req.json();
    if (typeof invoiceId !== "string") return json({ error: "A valid invoiceId is required" }, 400);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!supabaseUrl || !anonKey || !serviceKey || !paystackSecret) {
      return json({ error: "Veterinary Paystack payments are not configured" }, 503);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return json({ error: "Invalid or expired session" }, 401);

    const { data: visibleInvoice, error: invoiceAccessError } = await userClient
      .from("vet_consultation_invoices")
      .select("id, farm_id, status")
      .eq("id", invoiceId)
      .maybeSingle();
    if (invoiceAccessError || !visibleInvoice) return json({ error: "Invoice not found" }, 404);

    const { data: membership } = await userClient
      .from("farm_memberships")
      .select("farm_id")
      .eq("farm_id", visibleInvoice.farm_id)
      .eq("user_id", user.id)
      .eq("status", "ACTIVE")
      .maybeSingle();
    if (!membership) return json({ error: "Only an active farm member can pay this consultation invoice" }, 403);

    const admin = createClient(supabaseUrl, serviceKey);
    const { data: invoice, error: invoiceError } = await admin
      .from("vet_consultation_invoices")
      .select("id, invoice_number, gross_amount, currency, status")
      .eq("id", invoiceId)
      .maybeSingle();
    if (invoiceError || !invoice) return json({ error: "Invoice not found" }, 404);
    if (invoice.status === "PAID") return json({ error: "This invoice has already been paid" }, 409);
    if (!["ISSUED", "PENDING_PAYMENT"].includes(invoice.status)) {
      return json({ error: "This invoice is not available for payment" }, 409);
    }

    // Paystack does not emit a webhook for every abandoned checkout. Verify each
    // pending Paystack reference before deciding whether a new attempt is safe.
    const { data: pendingAttempts, error: pendingError } = await admin
      .from("vet_payment_transactions")
      .select("id, provider, provider_reference, amount, currency, status")
      .eq("invoice_id", invoice.id)
      .eq("status", "PENDING")
      .limit(10);
    if (pendingError) throw new Error("Could not inspect existing payment attempts");

    for (const attempt of pendingAttempts ?? []) {
      if (attempt.provider !== "PAYSTACK" || !attempt.provider_reference) {
        return json({
          error: "A payment through another method is still being processed. Check its status before starting another payment.",
          code: "PAYMENT_STILL_PROCESSING",
        }, 409);
      }

      const verifyResponse = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(attempt.provider_reference)}`,
        { headers: { Authorization: `Bearer ${paystackSecret}` } },
      );
      const verification = await verifyResponse.json();
      if (!verifyResponse.ok || !verification?.status || !verification?.data) {
        console.error("[vet-paystack-checkout] Paystack verification unavailable:", verification?.message);
        return json({
          error: "We could not confirm the previous payment attempt with Paystack. Please try again shortly; your invoice has not been unlocked.",
          code: "PAYMENT_STATUS_UNCONFIRMED",
        }, 503);
      }

      const verified = verification.data;
      const providerStatus = String(verified.status || "").toLowerCase();
      if (providerStatus === "success") {
        const receivedAmount = Number(verified.amount) / 100;
        const receivedCurrency = String(verified.currency || "").toUpperCase();
        if (Math.round(receivedAmount * 100) !== Math.round(Number(attempt.amount) * 100) ||
            receivedCurrency !== String(attempt.currency).toUpperCase()) {
          console.error("[vet-paystack-checkout] Verified payment amount/currency mismatch", attempt.id);
          return json({
            error: "Paystack reports a payment, but its amount or currency does not match this invoice. The invoice has been held for reconciliation; please contact support.",
            code: "PAYMENT_RECONCILIATION_REQUIRED",
          }, 409);
        }

        const { error: confirmError } = await admin.rpc("confirm_vet_consultation_payment", {
          p_transaction_id: attempt.id,
          p_provider_reference: attempt.provider_reference,
          p_amount: receivedAmount,
          p_currency: receivedCurrency,
          p_provider_payload: verified,
        });
        if (confirmError) throw new Error(confirmError.message);
        return json({ paymentConfirmed: true, message: "This invoice has already been paid. The invoice is being refreshed." });
      }

      if (["abandoned", "failed", "reversed"].includes(providerStatus)) {
        const { data: failureResult, error: failedError } = await admin.rpc("fail_vet_consultation_payment", {
          p_transaction_id: attempt.id,
          p_provider_payload: verified,
        });
        if (failedError) throw new Error("Could not close the previous payment attempt");
        if (failureResult?.status === "SUCCEEDED") {
          return json({ paymentConfirmed: true, message: "This invoice has already been paid. The invoice is being refreshed." });
        }
      } else {
        // pending, ongoing, processing, queued, or an unknown status must not
        // unlock the invoice: the customer may still complete that payment.
        return json({
          error: "The previous Paystack attempt is still processing. Wait for its final status, then refresh to retry if it was not completed.",
          code: "PAYMENT_STILL_PROCESSING",
          providerStatus,
        }, 409);
      }
    }

    // Re-read after verification. Never permit a retry if another request/webhook
    // has already completed payment or a different provider still has an attempt.
    const { data: refreshedInvoice, error: refreshError } = await admin
      .from("vet_consultation_invoices")
      .select("id, invoice_number, gross_amount, currency, status")
      .eq("id", invoice.id)
      .single();
    if (refreshError) throw refreshError;
    if (refreshedInvoice.status === "PAID") return json({ error: "This invoice has already been paid" }, 409);
    if (!["ISSUED", "PENDING_PAYMENT"].includes(refreshedInvoice.status)) {
      return json({ error: "This invoice is not available for payment" }, 409);
    }

    const { data: remainingPending, error: remainingError } = await admin
      .from("vet_payment_transactions")
      .select("id")
      .eq("invoice_id", invoice.id)
      .eq("status", "PENDING")
      .limit(1);
    if (remainingError) throw remainingError;
    if (remainingPending?.length) {
      return json({ error: "A payment attempt is still being processed. Please refresh shortly.", code: "PAYMENT_STILL_PROCESSING" }, 409);
    }

    const providerBlock = await collectionProviderBlock(admin, "paystack");
    if (providerBlock) return json(providerBlock.body, providerBlock.status);

    const transactionId = crypto.randomUUID();
    const reference = `dairiq_vet_${transactionId.replaceAll("-", "")}`;
    const amount = Number(refreshedInvoice.gross_amount);
    const currency = String(refreshedInvoice.currency || "KES").toUpperCase();

    const { error: insertError } = await admin.from("vet_payment_transactions").insert({
      id: transactionId,
      invoice_id: refreshedInvoice.id,
      provider: "PAYSTACK",
      provider_reference: reference,
      amount,
      currency,
      status: "PENDING",
    });
    if (insertError) {
      if (insertError.code === "23505") {
        return json({ error: "Another payment attempt has just started. Refresh the invoice before trying again.", code: "PAYMENT_STILL_PROCESSING" }, 409);
      }
      console.error("[vet-paystack-checkout] Transaction insert failed:", insertError.message);
      return json({ error: "Could not create a payment attempt" }, 500);
    }

    const { data: lockedInvoice, error: invoicePendingError } = await admin
      .from("vet_consultation_invoices")
      .update({ status: "PENDING_PAYMENT", updated_at: new Date().toISOString() })
      .eq("id", refreshedInvoice.id)
      .in("status", ["ISSUED", "PENDING_PAYMENT"])
      .select("id")
      .maybeSingle();
    if (invoicePendingError || !lockedInvoice) {
      await admin.from("vet_payment_transactions")
        .update({ status: "FAILED", provider_payload: { reason: "Could not lock invoice for payment" } })
        .eq("id", transactionId);
      return json({ error: "Could not prepare this invoice for payment" }, 500);
    }

    const siteUrl = (Deno.env.get("SITE_URL") || "https://dairiq.com").replace(/\/$/, "");
    const response = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${paystackSecret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email: user.email,
        amount: Math.round(amount * 100),
        currency,
        channels: currency === "KES" ? ["card", "mobile_money"] : ["card"],
        reference,
        callback_url: `${siteUrl}/app/health?vet_payment=success&reference=${encodeURIComponent(reference)}`,
        metadata: {
          kind: "vet_consultation",
          vet_transaction_id: transactionId,
          vet_invoice_id: refreshedInvoice.id,
          invoice_number: refreshedInvoice.invoice_number,
          farm_id: visibleInvoice.farm_id,
          payer_user_id: user.id,
        },
      }),
    });

    const checkout = await response.json();
    if (!response.ok || !checkout?.status || !checkout?.data?.authorization_url) {
      const { error: failError } = await admin.rpc("fail_vet_consultation_payment", {
        p_transaction_id: transactionId,
        p_provider_payload: checkout,
      });
      if (failError) {
        console.error("[vet-paystack-checkout] Could not release failed initialization:", failError.message);
      }
      return json({ error: checkout?.message || "Paystack could not initialise this payment" }, 502);
    }

    return json({ transactionId, reference, authorizationUrl: checkout.data.authorization_url });
  } catch (error) {
    console.error("[vet-paystack-checkout] Unexpected error:", error);
    return json({ error: "Unable to start payment. Please try again." }, 500);
  }
});
