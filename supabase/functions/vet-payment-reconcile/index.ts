import { createClient } from "npm:@supabase/supabase-js@2.58.0";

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
    if (typeof invoiceId !== "string" || !/^[0-9a-f-]{36}$/i.test(invoiceId)) {
      return json({ error: "A valid invoiceId is required" }, 400);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!supabaseUrl || !anonKey || !serviceKey || !paystackSecret) {
      return json({ error: "Veterinary payment reconciliation is not configured" }, 503);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return json({ error: "Invalid or expired session" }, 401);

    const { data: visibleInvoice, error: accessError } = await userClient
      .from("vet_consultation_invoices")
      .select("id, farm_id, status")
      .eq("id", invoiceId)
      .maybeSingle();
    if (accessError || !visibleInvoice) return json({ error: "Invoice not found" }, 404);

    const { data: membership } = await userClient.from("farm_memberships")
      .select("farm_id").eq("farm_id", visibleInvoice.farm_id).eq("user_id", user.id)
      .eq("status", "ACTIVE").maybeSingle();
    if (!membership) return json({ error: "You are not authorised to reconcile this farm invoice" }, 403);
    if (visibleInvoice.status === "PAID") return json({ status: "COMPLETED", alreadyPaid: true });

    const admin = createClient(supabaseUrl, serviceKey);
    const { data: attempts, error: attemptsError } = await admin
      .from("vet_payment_transactions")
      .select("id, provider, provider_reference, amount, currency, status")
      .eq("invoice_id", invoiceId)
      .eq("provider", "PAYSTACK")
      .eq("status", "PENDING")
      .order("created_at", { ascending: false })
      .limit(5);
    if (attemptsError) throw new Error("Could not load pending payment attempts");
    if (!attempts?.length) return json({ status: "NO_PENDING_PAYMENT" });

    let failedAttempt = false;
    for (const payment of attempts) {
      if (!payment.provider_reference) continue;
      const response = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(payment.provider_reference)}`,
        { headers: { Authorization: `Bearer ${paystackSecret}` } },
      );
      const result = await response.json();
      if (!response.ok || !result?.status || !result?.data) {
        console.error("[vet-payment-reconcile] Paystack verification unavailable", result?.message);
        return json({ status: "PENDING", message: "Paystack has not returned a verifiable status yet." });
      }

      const verified = result.data;
      if (String(verified.reference || "") !== payment.provider_reference) {
        console.error("[vet-payment-reconcile] Reference mismatch", payment.id);
        continue;
      }
      const metadata = typeof verified.metadata === "string"
        ? (() => { try { return JSON.parse(verified.metadata); } catch { return {}; } })()
        : (verified.metadata || {});
      if (metadata.kind !== "vet_consultation" || metadata.vet_transaction_id !== payment.id) {
        console.error("[vet-payment-reconcile] Metadata mismatch", payment.id);
        continue;
      }

      const providerStatus = String(verified.status || "").toLowerCase();
      if (providerStatus === "success") {
        const receivedAmount = Number(verified.amount) / 100;
        const receivedCurrency = String(verified.currency || "").toUpperCase();
        if (!Number.isFinite(receivedAmount) ||
            Math.round(receivedAmount * 100) !== Math.round(Number(payment.amount) * 100) ||
            receivedCurrency !== String(payment.currency).toUpperCase()) {
          console.error("[vet-payment-reconcile] Amount/currency mismatch", payment.id);
          return json({ error: "Paystack reports a payment, but its amount or currency does not match this invoice. It has been held for reconciliation." }, 409);
        }
        const { error: confirmError } = await admin.rpc("confirm_vet_consultation_payment", {
          p_transaction_id: payment.id,
          p_provider_reference: payment.provider_reference,
          p_amount: receivedAmount,
          p_currency: receivedCurrency,
          p_provider_payload: verified,
        });
        if (confirmError) throw new Error("Paystack verified the payment but DairiQ could not complete confirmation");
        return json({ status: "COMPLETED", reference: payment.provider_reference });
      }

      if (["failed", "abandoned", "reversed"].includes(providerStatus)) {
        const { error: failError } = await admin.rpc("fail_vet_consultation_payment", {
          p_transaction_id: payment.id,
          p_provider_payload: verified,
        });
        if (failError) throw new Error("Could not record the final failed payment status");
        failedAttempt = true;
      } else {
        return json({ status: "PENDING", providerStatus });
      }
    }

    return json({ status: failedAttempt ? "FAILED" : "PENDING" });
  } catch (error) {
    console.error("[vet-payment-reconcile] Unexpected error", error);
    return json({ error: "Unable to reconcile this veterinary payment" }, 500);
  }
});