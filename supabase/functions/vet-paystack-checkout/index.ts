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
    if (typeof invoiceId !== "string") return json({ error: "A valid invoiceId is required" }, 400);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!supabaseUrl || !anonKey || !serviceKey || !paystackSecret) {
      return json({ error: "Veterinary card payments are not configured" }, 503);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return json({ error: "Invalid or expired session" }, 401);

    // RLS exposes invoices only to the veterinarian and members of the relevant farm.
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
    if (!["ISSUED", "PENDING_PAYMENT"].includes(invoice.status)) {
      return json({ error: "This invoice is not available for payment" }, 409);
    }

    const { data: existing } = await admin
      .from("vet_payment_transactions")
      .select("id, created_at")
      .eq("invoice_id", invoice.id)
      .eq("status", "PENDING")
      .maybeSingle();

    if (existing) {
      const ageMinutes = (Date.now() - new Date(existing.created_at).getTime()) / 60000;
      if (ageMinutes < 10) {
        return json({ error: "A payment attempt is still pending. Wait for provider confirmation, then retry after 10 minutes if the invoice has not updated." }, 409);
      }
      await admin.from("vet_payment_transactions")
        .update({ status: "FAILED", provider_payload: { reason: "Expired while awaiting Paystack confirmation" } })
        .eq("id", existing.id).eq("status", "PENDING");
      await admin.from("vet_consultation_invoices")
        .update({ status: "ISSUED", updated_at: new Date().toISOString() })
        .eq("id", invoice.id).eq("status", "PENDING_PAYMENT");
    }

    const transactionId = crypto.randomUUID();
    const reference = `dairiq_vet_${transactionId.replaceAll("-", "")}`;
    const amount = Number(invoice.gross_amount);
    const currency = String(invoice.currency || "KES").toUpperCase();

    const { error: insertError } = await admin.from("vet_payment_transactions").insert({
      id: transactionId,
      invoice_id: invoice.id,
      provider: "PAYSTACK",
      provider_reference: reference,
      amount,
      currency,
      status: "PENDING",
    });

    if (insertError) {
      console.error("[vet-paystack-checkout] Transaction insert failed:", insertError.message);
      return json({ error: "Could not create a payment attempt" }, 500);
    }

    const { data: lockedInvoice, error: invoicePendingError } = await admin
      .from("vet_consultation_invoices")
      .update({ status: "PENDING_PAYMENT", updated_at: new Date().toISOString() })
      .eq("id", invoice.id)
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
        reference,
        callback_url: `${siteUrl}/app/health?vet_payment=success&reference=${encodeURIComponent(reference)}`,
        metadata: {
          kind: "vet_consultation",
          vet_transaction_id: transactionId,
          vet_invoice_id: invoice.id,
          invoice_number: invoice.invoice_number,
          farm_id: visibleInvoice.farm_id,
          payer_user_id: user.id,
        },
      }),
    });

    const checkout = await response.json();
    if (!response.ok || !checkout?.status || !checkout?.data?.authorization_url) {
      await admin.from("vet_payment_transactions")
        .update({ status: "FAILED", provider_payload: checkout })
        .eq("id", transactionId);
      await admin.from("vet_consultation_invoices")
        .update({ status: "ISSUED", updated_at: new Date().toISOString() })
        .eq("id", invoice.id)
        .eq("status", "PENDING_PAYMENT");
      return json({ error: checkout?.message || "Paystack could not initialise this payment" }, 502);
    }

    return json({
      transactionId,
      reference,
      authorizationUrl: checkout.data.authorization_url,
    });
  } catch (error) {
    console.error("[vet-paystack-checkout] Unexpected error:", error);
    return json({ error: "Unable to start payment. Please try again." }, 500);
  }
});
