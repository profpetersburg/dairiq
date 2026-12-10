import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Modela-Webhook-Secret",
};

const MODELA_BASE = Deno.env.get("MODELA_API_BASE_URL") || "https://www.modelainsurance.com/api/v1";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  try {
    const secret = Deno.env.get("MODELA_WEBHOOK_SECRET");
    if (!secret) {
      console.error("[modela-webhook] MODELA_WEBHOOK_SECRET is not configured");
      return json({ error: "Webhook receiver is not configured" }, 503);
    }
    if (req.headers.get("X-Modela-Webhook-Secret") !== secret) return json({ error: "Unauthorized" }, 401);

    const body = await req.json();
    const orderId = String(body.order_id || "");
    if (!orderId) return json({ error: "Missing order_id" }, 400);

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: appRow, error: appError } = await supabase
      .from("insurance_applications")
      .select("id,modela_order_id")
      .eq("modela_order_id", orderId)
      .maybeSingle();
    if (appError || !appRow) return json({ error: "Application not found" }, 404);

    // Webhook payloads are notifications, not authority for payment or cover.
    // Reconcile against Modela's canonical order before changing application state.
    const username = Deno.env.get("MODELA_USERNAME");
    const password = Deno.env.get("MODELA_PASSWORD");
    if (!username || !password) return json({ error: "Modela live credentials are not configured" }, 503);

    const authResponse = await fetch(`${MODELA_BASE}/auth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    const authText = await authResponse.text();
    if (!authResponse.ok) {
      console.error("[modela-webhook] Modela authentication failed:", authResponse.status, authText.slice(0, 500));
      return json({ error: "Could not authenticate with Modela for webhook verification" }, 502);
    }
    let authData: Record<string, unknown> = {};
    try { authData = JSON.parse(authText); } catch { return json({ error: "Invalid Modela authentication response" }, 502); }
    const modelaToken = String(authData.access || authData.access_token || authData.token || "");
    if (!modelaToken) return json({ error: "Modela authentication response did not contain a token" }, 502);

    const orderResponse = await fetch(`${MODELA_BASE}/insurance/orders/${encodeURIComponent(orderId)}/`, {
      headers: { Authorization: `Bearer ${modelaToken}` },
    });
    const orderText = await orderResponse.text();
    if (!orderResponse.ok) {
      console.error("[modela-webhook] Canonical Modela order lookup failed:", orderResponse.status, orderText.slice(0, 500));
      return json({ error: "Could not verify canonical Modela order state" }, 502);
    }
    let orderData: Record<string, unknown> = {};
    try { orderData = JSON.parse(orderText); } catch { return json({ error: "Invalid canonical Modela order response" }, 502); }
    if (String(orderData.id || orderData.order_id || orderId) !== orderId) {
      return json({ error: "Modela order identity mismatch" }, 409);
    }

    const canonicalStatus = String(orderData.status || orderData.modela_status || "").toLowerCase();
    if (!canonicalStatus) return json({ error: "Canonical Modela order has no status" }, 502);

    await supabase.rpc("record_insurance_event", {
      p_application_id: appRow.id,
      p_event_type: String(body.event_type || "webhook_event"),
      p_event_description: String(body.description || "Modela webhook received and reconciled"),
      p_modela_event_id: body.event_id ? String(body.event_id) : null,
      p_modela_status: canonicalStatus,
      p_event_data: { webhook: body, canonical_order: orderData },
      p_occurred_at: body.occurred_at || new Date().toISOString(),
    });

    const { error: syncError } = await supabase.rpc("sync_insurance_application_status", {
      p_application_id: appRow.id,
      p_modela_status: canonicalStatus,
      p_modela_order_data: orderData,
    });
    if (syncError) {
      console.error("[modela-webhook] Canonical status sync failed:", syncError.message);
      return json({ error: "Verified Modela event could not be synchronised" }, 500);
    }

    await supabase.rpc("log_integration_request", {
      p_api_endpoint: "POST /webhook/modela",
      p_request_method: "POST",
      p_application_id: appRow.id,
      p_modela_order_id: orderId,
      p_http_status: 200,
      p_error_details: null,
      p_retry_count: 0,
      p_processing_status: "COMPLETED",
      p_response_time_ms: null,
    });

    return json({
      received: true,
      reconciled: true,
      modela_status: canonicalStatus,
      cover_in_force: orderData.cover_in_force === true,
    });
  } catch (err) {
    console.error("[modela-webhook] Error:", (err as Error).message);
    return json({ error: "Internal error" }, 500);
  }
});
