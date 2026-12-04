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

function normalisePhone(phone: string): string | null {
  const compact = phone.replace(/\s/g, "").replace(/^\+/, "");
  const normalized = compact.startsWith("254")
    ? compact
    : compact.startsWith("0")
      ? `254${compact.slice(1)}`
      : compact.startsWith("7") && compact.length === 9
        ? `254${compact}`
        : "";
  return /^254[17]\d{8}$/.test(normalized) ? normalized : null;
}

function callbackUrl(): string {
  const base = `${Deno.env.get("SUPABASE_URL")}/functions/v1/mpesa-callback`;
  const secret = Deno.env.get("MPESA_CALLBACK_SECRET");
  if (!secret) return base;
  const url = new URL(base);
  url.searchParams.set("token", secret);
  return url.toString();
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Authentication required" }, 401);

    const body = await req.json();
    const invoiceId = body?.invoiceId;
    const phone = typeof body?.phone === "string" ? normalisePhone(body.phone) : null;
    if (typeof invoiceId !== "string" || !phone) {
      return json({ error: "A valid invoiceId and Kenyan Safaricom phone number are required" }, 400);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const consumerKey = Deno.env.get("MPESA_CONSUMER_KEY");
    const consumerSecret = Deno.env.get("MPESA_CONSUMER_SECRET");
    const passkey = Deno.env.get("MPESA_PASSKEY");
    const shortcode = Deno.env.get("MPESA_SHORTCODE");
    if (!supabaseUrl || !anonKey || !serviceKey || !consumerKey || !consumerSecret || !passkey || !shortcode) {
      return json({ error: "Veterinary M-Pesa payments are not configured for this environment" }, 503);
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
    if (String(invoice.currency).toUpperCase() !== "KES") {
      return json({ error: "M-Pesa veterinary invoices must be denominated in KES" }, 409);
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
        return json({ error: "A payment attempt is still pending. Wait for the M-Pesa callback, then retry after 10 minutes if the invoice has not updated." }, 409);
      }
      await admin.from("vet_payment_transactions")
        .update({ status: "FAILED", provider_payload: { reason: "Expired while awaiting M-Pesa callback" } })
        .eq("id", existing.id).eq("status", "PENDING");
      await admin.from("vet_consultation_invoices")
        .update({ status: "ISSUED", updated_at: new Date().toISOString() })
        .eq("id", invoice.id).eq("status", "PENDING_PAYMENT");
    }

    const transactionId = crypto.randomUUID();
    const reference = `dairiq_vet_mpesa_${transactionId.replaceAll("-", "")}`;
    const amount = Number(invoice.gross_amount);
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isInteger(amount)) {
      return json({ error: "M-Pesa requires a positive whole-number KES invoice amount" }, 409);
    }

    const { error: insertError } = await admin.from("vet_payment_transactions").insert({
      id: transactionId,
      invoice_id: invoice.id,
      provider: "MPESA",
      provider_reference: reference,
      amount,
      currency: "KES",
      status: "PENDING",
      provider_payload: { phone, checkout_provider: "DARAJA_STK" },
    });
    if (insertError) {
      console.error("[vet-mpesa-checkout] Payment insert failed:", insertError.message);
      return json({ error: "Could not create a payment attempt" }, 500);
    }

    const { data: lockedInvoice, error: lockError } = await admin
      .from("vet_consultation_invoices")
      .update({ status: "PENDING_PAYMENT", updated_at: new Date().toISOString() })
      .eq("id", invoice.id)
      .in("status", ["ISSUED", "PENDING_PAYMENT"])
      .select("id")
      .maybeSingle();
    if (lockError || !lockedInvoice) {
      await admin.from("vet_payment_transactions")
        .update({ status: "FAILED", provider_payload: { reason: "Could not lock invoice" } })
        .eq("id", transactionId);
      return json({ error: "Could not prepare this invoice for payment" }, 409);
    }

    const environment = Deno.env.get("MPESA_ENV") || "sandbox";
    if (environment !== "sandbox") {
      await admin.from("vet_payment_transactions").update({
        status: "FAILED", provider_payload: { phone, reason: "Staging veterinary checkout is restricted to Daraja sandbox" },
      }).eq("id", transactionId);
      await admin.from("vet_consultation_invoices").update({ status: "ISSUED" }).eq("id", invoice.id).eq("status", "PENDING_PAYMENT");
      return json({ error: "Veterinary M-Pesa checkout is restricted to sandbox in this environment" }, 403);
    }
    const apiHost = "https://sandbox.safaricom.co.ke";
    const authResponse = await fetch(`${apiHost}/oauth/v1/generate?grant_type=client_credentials`, {
      headers: { Authorization: `Basic ${btoa(`${consumerKey}:${consumerSecret}`)}` },
    });
    const authData = await authResponse.json();
    if (!authResponse.ok || !authData?.access_token) {
      await admin.from("vet_payment_transactions").update({
        status: "FAILED", provider_payload: { reason: "Daraja authentication failed", response: authData },
      }).eq("id", transactionId);
      await admin.from("vet_consultation_invoices").update({ status: "ISSUED" }).eq("id", invoice.id).eq("status", "PENDING_PAYMENT");
      return json({ error: "M-Pesa authentication failed" }, 502);
    }

    const timestamp = new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);
    const password = btoa(`${shortcode}${passkey}${timestamp}`);
    const stkResponse = await fetch(`${apiHost}/mpesa/stkpush/v1/processrequest`, {
      method: "POST",
      headers: { Authorization: `Bearer ${authData.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        BusinessShortCode: shortcode,
        Password: password,
        Timestamp: timestamp,
        TransactionType: "CustomerPayBillOnline",
        Amount: Math.round(amount),
        PartyA: phone,
        PartyB: shortcode,
        PhoneNumber: phone,
        CallBackURL: callbackUrl(),
        AccountReference: "DairiqVet",
        TransactionDesc: `Vet invoice ${invoice.invoice_number}`,
      }),
    });
    const stk = await stkResponse.json();
    if (!stkResponse.ok || stk?.ResponseCode !== "0" || !stk?.CheckoutRequestID) {
      await admin.from("vet_payment_transactions").update({
        status: "FAILED", provider_payload: { phone, stk_response: stk },
      }).eq("id", transactionId);
      await admin.from("vet_consultation_invoices").update({ status: "ISSUED" }).eq("id", invoice.id).eq("status", "PENDING_PAYMENT");
      return json({ error: stk?.errorMessage || stk?.ResponseDescription || "M-Pesa could not start the payment request" }, 502);
    }

    await admin.from("vet_payment_transactions").update({
      provider_payload: {
        phone,
        checkout_request_id: stk.CheckoutRequestID,
        merchant_request_id: stk.MerchantRequestID ?? null,
        stk_response: stk,
      },
    }).eq("id", transactionId);

    return json({
      transactionId,
      reference,
      checkoutRequestId: stk.CheckoutRequestID,
      status: "STK_SENT",
      message: "M-Pesa payment prompt sent. Enter your M-Pesa PIN to complete the invoice payment.",
    });
  } catch (error) {
    console.error("[vet-mpesa-checkout] Unexpected error:", error);
    return json({ error: "Unable to start M-Pesa payment. Please try again." }, 500);
  }
});
