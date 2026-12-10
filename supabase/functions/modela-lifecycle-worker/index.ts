import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const jsonHeaders = { "Content-Type": "application/json" };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: jsonHeaders });
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const expected = Deno.env.get("MODELA_LIFECYCLE_WORKER_SECRET");
  const provided = req.headers.get("x-modela-worker-secret") || "";
  if (!expected) return json({ error: "Worker authentication is not configured" }, 503);
  if (!constantTimeEqual(expected, provided)) return json({ error: "Unauthorized" }, 401);

  const environment = (Deno.env.get("MODELA_LIFECYCLE_ENVIRONMENT") || "").toLowerCase();
  if (environment !== "sandbox" && environment !== "live") {
    return json({ error: "Set MODELA_LIFECYCLE_ENVIRONMENT explicitly to sandbox or live" }, 503);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return json({ error: "Supabase service configuration is missing" }, 503);
  const supabase = createClient(supabaseUrl, serviceRoleKey);

  const base = environment === "sandbox"
    ? (Deno.env.get("MODELA_SANDBOX_BASE_URL") || "https://www.modelainsurance.com/api/v1/sandbox").replace(/\/+$/, "")
    : (Deno.env.get("MODELA_API_BASE_URL") || "").replace(/\/+$/, "");
  if (!base) return json({ error: "MODELA_API_BASE_URL is required in live mode" }, 503);

  const productId = environment === "sandbox"
    ? (Deno.env.get("MODELA_SANDBOX_PRODUCT_ID") || "SYNTHETIC-LIVESTOCK")
    : (Deno.env.get("MODELA_LIVE_PRODUCT_ID") || "GEMINIA-LIVESTOCK-REQUEST");

  let authHeaders: Record<string, string>;
  if (environment === "sandbox") {
    const sandboxKey = Deno.env.get("MODELA_SANDBOX_KEY");
    if (!sandboxKey) return json({ error: "MODELA_SANDBOX_KEY is required in sandbox mode" }, 503);
    authHeaders = {
      "X-Modela-Sandbox-Partner": "dairiq",
      "X-Modela-Sandbox-Key": sandboxKey,
    };
  } else {
    const username = Deno.env.get("MODELA_USERNAME");
    const password = Deno.env.get("MODELA_PASSWORD");
    if (!username || !password) return json({ error: "Live Modela credentials are not configured" }, 503);
    const authRes = await fetch(`${base}/auth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    if (!authRes.ok) return json({ error: `Modela authentication failed: HTTP ${authRes.status}` }, 502);
    const authData = await authRes.json();
    const token = authData.access || authData.access_token || authData.token;
    if (!token) return json({ error: "Modela authentication response did not contain a token" }, 502);
    authHeaders = { Authorization: `Bearer ${token}` };
  }

  // Sandbox uses a separate API route and header-based credentials. Never let
  // the sandbox worker see live-product applications (or vice versa).
  const orderPath = (id: string, suffix = "") => environment === "sandbox"
    ? `${base}/orders/${encodeURIComponent(id)}${suffix}`
    : `${base}/insurance/orders/${encodeURIComponent(id)}${suffix}`;

  try {
    const pendingStatuses = [
      "SUBMITTED", "UNDERWRITING", "QUOTE_PENDING", "QUOTATION_AVAILABLE",
      "AWAITING_ACCEPTANCE", "PAYMENT_INITIATED", "PAYMENT_CONFIRMED",
      "SETTLEMENT_PENDING", "POLICY_ISSUANCE_PENDING", "POLICY_ISSUED",
    ];
    let query = supabase
      .from("insurance_applications")
      .select("id, modela_order_id, status, modela_product_id, modela_response")
      .not("modela_order_id", "is", null)
      .eq("modela_product_id", productId)
      .in("status", pendingStatuses)
      .order("updated_at", { ascending: true })
      .limit(50);

    if (environment === "sandbox") {
      // Extra guard: only synthetic rows explicitly marked as sandbox qualify.
      query = query.filter("modela_response->>environment", "eq", "sandbox")
        .filter("modela_response->>synthetic", "eq", "true");
    } else {
      query = query.neq("modela_product_id", "SYNTHETIC-LIVESTOCK");
    }

    const { data: applications, error } = await query;
    if (error) throw error;

    const results: Array<{ application_id: string; ok: boolean; error?: string }> = [];
    for (const app of applications || []) {
      try {
        const headers = { ...authHeaders };
        const [orderRes, eventsRes] = await Promise.all([
          fetch(orderPath(app.modela_order_id), { headers }),
          fetch(orderPath(app.modela_order_id, "/events"), { headers }),
        ]);
        if (!orderRes.ok) throw new Error(`Order read failed: HTTP ${orderRes.status}`);
        const order = await orderRes.json();

        // Reject an environment/product mismatch before writing any status.
        if (environment === "sandbox" &&
            (order.environment !== "sandbox" || order.synthetic !== true ||
             order.product !== productId)) {
          throw new Error("Sandbox order response failed synthetic-environment validation");
        }
        if (environment === "live" &&
            (order.environment === "sandbox" || order.synthetic === true ||
             order.product === "SYNTHETIC-LIVESTOCK")) {
          throw new Error("Refusing to sync a synthetic Modela order in live mode");
        }

        const { error: syncError } = await supabase.rpc("sync_insurance_application_status", {
          p_application_id: app.id,
          p_modela_status: String(order.status || "unknown"),
          p_modela_order_data: order,
        });
        if (syncError) throw syncError;

        if (eventsRes.ok) {
          const raw = await eventsRes.json();
          const events = Array.isArray(raw) ? raw : (Array.isArray(raw.events) ? raw.events : []);
          for (const event of events) {
            const kind = String(event.kind || event.type || event.event_type || "unknown");
            const { error: eventError } = await supabase.rpc("record_insurance_event", {
              p_application_id: app.id,
              p_event_type: kind,
              p_modela_event_id: event.id == null ? null : String(event.id),
              p_event_description: String(event.description || kind.replace(/_/g, " ")),
              p_modela_status: String(order.status || ""),
              p_event_data: event,
              p_occurred_at: event.created_at || event.occurred_at || event.timestamp || new Date().toISOString(),
            });
            if (eventError) throw eventError;
          }
        } else if (eventsRes.status !== 404) {
          throw new Error(`Events read failed: HTTP ${eventsRes.status}`);
        }
        results.push({ application_id: app.id, ok: true });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        console.error("[modela-lifecycle-worker]", app.id, message);
        results.push({ application_id: app.id, ok: false, error: message });
      }
    }

    return json({
      environment,
      product_id: productId,
      processed: results.length,
      succeeded: results.filter(r => r.ok).length,
      failed: results.filter(r => !r.ok).length,
      results,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("[modela-lifecycle-worker]", message);
    return json({ error: message }, 502);
  }
});
