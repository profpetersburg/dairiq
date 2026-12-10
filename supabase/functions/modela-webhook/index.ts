import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// Modela webhook receiver. Modela sends status updates here when configured.
// The webhook is unauthenticated at the gateway (verify_jwt=false) so Modela's
// server can reach it, but a shared secret validates authenticity.
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  try {
    // Validate shared secret
    const webhookSecret = Deno.env.get("MODELA_WEBHOOK_SECRET");
    const provided = req.headers.get("X-Modela-Webhook-Secret") || "";
    if (!webhookSecret) {
      console.error("[modela-webhook] MODELA_WEBHOOK_SECRET is not configured; refusing unsigned callbacks");
      return json({ error: "Webhook authentication is not configured" }, 503);
    }
    if (provided.length !== webhookSecret.length) return json({ error: "Unauthorized" }, 401);
    let secretMismatch = 0;
    for (let i = 0; i < webhookSecret.length; i++) secretMismatch |= webhookSecret.charCodeAt(i) ^ provided.charCodeAt(i);
    if (secretMismatch !== 0) return json({ error: "Unauthorized" }, 401);

    const body = await req.json();
    const { order_id, event_type, event_id, status, description, occurred_at, data } = body;

    if (!order_id) {
      return json({ error: "Missing order_id" }, 400);
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Find the application by Modela order id
    const { data: appRow } = await supabase
      .from("insurance_applications")
      .select("id")
      .eq("modela_order_id", order_id)
      .maybeSingle();

    if (!appRow) {
      console.error("[modela-webhook] No application found for order_id:", order_id);
      return json({ error: "Application not found" }, 404);
    }

    // Record the event idempotently
    await supabase.rpc("record_insurance_event", {
      p_application_id: appRow.id,
      p_event_type: event_type || "webhook_event",
      p_event_description: description || "",
      p_modela_event_id: event_id || null,
      p_modela_status: status || null,
      p_event_data: data || body,
      p_occurred_at: occurred_at || new Date().toISOString(),
    });

    // Sync the application status if a status was provided
    if (status) {
      await supabase.rpc("sync_insurance_application_status", {
        p_application_id: appRow.id,
        p_modela_status: status,
        p_modela_order_data: data || {},
      });
    }

    // Log the webhook receipt
    await supabase.rpc("log_integration_request", {
      p_api_endpoint: "POST /webhook/modela",
      p_request_method: "POST",
      p_application_id: appRow.id,
      p_modela_order_id: order_id,
      p_http_status: 200,
      p_error_details: null,
      p_retry_count: 0,
      p_processing_status: "COMPLETED",
      p_response_time_ms: null,
    });

    return json({ received: true });
  } catch (err) {
    console.error("[modela-webhook] Error:", (err as Error).message);
    return json({ error: "Internal error" }, 500);
  }
});
