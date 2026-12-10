import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders = { "Content-Type": "application/json" };

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const expected = Deno.env.get("MODELA_LIFECYCLE_WORKER_SECRET");
  const provided = req.headers.get("x-modela-worker-secret");
  if (!expected || !provided || provided.length !== expected.length) {
    return new Response(JSON.stringify({ error: "Worker authentication is not configured" }), { status: 503, headers: corsHeaders });
  }
  let match = 0;
  for (let i = 0; i < expected.length; i++) match |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
  if (match !== 0) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const base = Deno.env.get("MODELA_API_BASE_URL") || "https://www.modelainsurance.com/api/v1";
  const username = Deno.env.get("MODELA_USERNAME");
  const password = Deno.env.get("MODELA_PASSWORD");
  if (!username || !password) return new Response(JSON.stringify({ error: "Live Modela credentials are not configured" }), { status: 503, headers: corsHeaders });

  try {
    const authRes = await fetch(`${base}/auth/token`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    if (!authRes.ok) throw new Error(`Modela authentication failed: HTTP ${authRes.status}`);
    const authData = await authRes.json();
    const token = authData.access || authData.access_token || authData.token;
    if (!token) throw new Error("Modela authentication response did not contain a token");

    const pendingStatuses = [
      "SUBMITTED", "UNDERWRITING", "QUOTE_PENDING", "QUOTATION_AVAILABLE",
      "AWAITING_ACCEPTANCE", "PAYMENT_INITIATED", "PAYMENT_CONFIRMED",
      "SETTLEMENT_PENDING", "POLICY_ISSUANCE_PENDING", "POLICY_ISSUED",
    ];
    const { data: applications, error } = await supabase
      .from("insurance_applications")
      .select("id, modela_order_id, status")
      .not("modela_order_id", "is", null)
      .in("status", pendingStatuses)
      .order("updated_at", { ascending: true })
      .limit(50);
    if (error) throw error;

    const results: Array<{ application_id: string; ok: boolean; error?: string }> = [];
    for (const app of applications || []) {
      try {
        const headers = { Authorization: `Bearer ${token}` };
        const [orderRes, eventsRes] = await Promise.all([
          fetch(`${base}/insurance/orders/${app.modela_order_id}`, { headers }),
          fetch(`${base}/insurance/orders/${app.modela_order_id}/events`, { headers }),
        ]);
        if (!orderRes.ok) throw new Error(`Order read failed: HTTP ${orderRes.status}`);
        const order = await orderRes.json();
        await supabase.rpc("sync_insurance_application_status", {
          p_application_id: app.id,
          p_modela_status: String(order.status || "unknown"),
          p_modela_order_data: order,
        });

        if (eventsRes.ok) {
          const raw = await eventsRes.json();
          const events = Array.isArray(raw) ? raw : (Array.isArray(raw.events) ? raw.events : []);
          for (const event of events) {
            const kind = String(event.kind || "unknown");
            await supabase.rpc("record_insurance_event", {
              p_application_id: app.id,
              p_event_type: kind,
              p_event_description: kind.replace(/_/g, " "),
              p_modela_event_id: event.id == null ? null : String(event.id),
              p_modela_status: order.status || null,
              p_event_data: event,
              p_occurred_at: event.created_at || new Date().toISOString(),
            });
          }
        }
        results.push({ application_id: app.id, ok: true });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        console.error("[modela-lifecycle-worker]", app.id, message);
        results.push({ application_id: app.id, ok: false, error: message });
      }
    }

    return new Response(JSON.stringify({
      processed: results.length,
      succeeded: results.filter(r => r.ok).length,
      failed: results.filter(r => !r.ok).length,
      results,
    }), { status: 200, headers: corsHeaders });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("[modela-lifecycle-worker]", message);
    return new Response(JSON.stringify({ error: message }), { status: 502, headers: corsHeaders });
  }
});
