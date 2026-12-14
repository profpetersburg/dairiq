import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const BASE = (Deno.env.get("MODELA_SANDBOX_BASE_URL") || "https://www.modelainsurance.com/api/v1/sandbox").replace(/\/+$/, "");
const KEY = Deno.env.get("MODELA_SANDBOX_KEY") || "";
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  try {
    if ((Deno.env.get("MODELA_ENVIRONMENT") || "staging") !== "staging") return json({ error: "This receiver is restricted to the DairiQ staging environment." }, 403);
    if (!KEY) return json({ error: "MODELA_SANDBOX_KEY is not configured in staging." }, 503);
    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) return json({ error: "Authentication required" }, 401);
    const url = new URL(req.url);
    const parts = url.pathname.split("/").filter(Boolean);
    const action = parts.at(-1) || "";
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const userClient = createClient(supabaseUrl, anon, { global: { headers: { Authorization: authHeader } } });
    const admin = createClient(supabaseUrl, serviceKey);
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return json({ error: "Invalid session" }, 401);

    const applicationId = String((body as Record<string, unknown>).application_id || url.searchParams.get("application_id") || "");
    if (!applicationId) return json({ error: "application_id is required" }, 400);
    const { data: visible, error: visibilityError } = await userClient.rpc("get_insurance_application", { p_application_id: applicationId });
    if (visibilityError || !visible || (Array.isArray(visible) && visible.length === 0)) return json({ error: "Application not found or access denied" }, 404);
    const { data: app, error: appError } = await admin.from("insurance_applications").select("id,modela_order_id,status,modela_status").eq("id", applicationId).maybeSingle();
    if (appError || !app?.modela_order_id) return json({ error: "A submitted Modela order is required." }, 409);
    if (!["POLICY_ISSUED","ACTIVE","EXPIRED"].includes(String(app.status).toUpperCase()) &&
        !["issued","active","expired"].includes(String(app.modela_status).toLowerCase())) {
      return json({ error: "Servicing cases are available only after policy issuance." }, 409);
    }

    const caseUrl = (suffix = "") => BASE + "/orders/" + encodeURIComponent(app.modela_order_id!) + "/service-cases" + suffix;
    const headers = new Headers({ "X-Modela-Sandbox-Partner": "dairiq", "X-Modela-Sandbox-Key": KEY });
    const call = async (target: string, method = "GET", payload?: unknown, idem?: string) => {
      const h = new Headers(headers);
      if (payload !== undefined) h.set("Content-Type", "application/json");
      if (idem) h.set("Idempotency-Key", idem);
      return fetch(target, { method, headers: h, ...(payload === undefined ? {} : { body: JSON.stringify(payload) }) });
    };

    if (action === "create-case") {
      const kind = String((body as Record<string, unknown>).kind || "");
      const summary = String((body as Record<string, unknown>).summary || "").trim();
      const partnerReference = String((body as Record<string, unknown>).partner_reference || "").trim();
      if (!["claim","cancellation","renewal","support"].includes(kind)) return json({ error: "Unsupported servicing case kind." }, 400);
      if (summary.length < 10 || summary.length > 2000) return json({ error: "Summary must be between 10 and 2,000 characters." }, 400);
      const ref = partnerReference || "DAIRIQ-" + applicationId;
      const idem = "dairiq-service-case-" + applicationId + "-" + crypto.randomUUID();
      const response = await call(caseUrl(), "POST", { kind, partner_reference: ref, summary }, idem);
      const raw = await response.text();
      let result: Record<string, unknown> = {};
      try { result = JSON.parse(raw); } catch { result = { detail: raw.slice(0, 1000) }; }
      if (!response.ok) return json({ error: "Modela could not register the servicing case.", status: response.status, detail: result }, 502);
      const caseId = String(result.id || result.case_id || "");
      if (!caseId) return json({ error: "Modela accepted the request but did not return a case ID.", accepted: true, response: result }, 502);
      const { error: saveError } = await admin.from("insurance_service_cases").upsert({
        application_id: applicationId, modela_case_id: caseId, kind, partner_reference: ref,
        summary, status: String(result.status || "received"), provider_response: result,
      }, { onConflict: "modela_case_id" });
      if (saveError) return json({ error: "Modela accepted the case but DairiQ could not persist its audit record.", accepted: true, case_id: caseId }, 500);
      return json({ case: { ...result, id: caseId }, sandbox: true });
    }

    if (action === "sync-events") {
      const response = await fetch(BASE + "/orders/" + encodeURIComponent(app.modela_order_id) + "/events", { headers });
      const raw = await response.text();
      if (!response.ok) return json({ error: "Could not retrieve Modela lifecycle events.", status: response.status, detail: raw.slice(0, 800) }, 502);
      let result: Record<string, unknown> = {};
      try { result = JSON.parse(raw); } catch { result = { raw }; }
      const rows = Array.isArray(result) ? result : (Array.isArray(result.events) ? result.events : Array.isArray(result.results) ? result.results : []);
      for (const event of rows as Record<string, unknown>[]) {
        const id = String(event.id || event.event_id || "");
        const type = String(event.type || event.event_type || "");
        if (!id || !type.startsWith("insurance.")) continue;
        const state = type.slice("insurance.".length);
        const lifecycle: Record<string,string> = { issued:"POLICY_ISSUED", active:"ACTIVE", expired:"EXPIRED" };
        const createdAt = event.created_at ? new Date(String(event.created_at)).toISOString() : new Date().toISOString();
        await admin.from("insurance_events").upsert({
          application_id: applicationId, modela_event_id: id, event_type: type,
          event_description: state.startsWith("service_case_") ? "Modela servicing case milestone; policy status is unchanged." : "Modela policy lifecycle event retrieved from event history.",
          modela_status: event.status ? String(event.status) : state,
          event_data: event, occurred_at: createdAt,
        }, { onConflict: "modela_event_id", ignoreDuplicates: true });
        if (lifecycle[state]) await admin.from("insurance_applications").update({ status: lifecycle[state], modela_status: state, updated_at: new Date().toISOString() }).eq("id", applicationId);
      }
      return json({ synced: rows.length, sandbox: true });
    }

    if (action === "list-cases") {
      const response = await call(caseUrl());
      const raw = await response.text();
      if (!response.ok) return json({ error: "Could not retrieve servicing cases from Modela.", status: response.status, detail: raw.slice(0, 800) }, 502);
      let result: Record<string, unknown> = {};
      try { result = JSON.parse(raw); } catch { result = { raw }; }
      const rows = Array.isArray(result) ? result : (Array.isArray(result.service_cases) ? result.service_cases : Array.isArray(result.results) ? result.results : []);
      for (const row of rows as Record<string, unknown>[]) {
        const id = String(row.id || row.case_id || "");
        if (!id) continue;
        await admin.from("insurance_service_cases").upsert({
          application_id: applicationId, modela_case_id: id, kind: String(row.kind || "support"),
          partner_reference: String(row.partner_reference || "DAIRIQ-" + applicationId),
          summary: String(row.summary || "Servicing case received from Modela"),
          status: String(row.status || "received"), insurer_reference: row.insurer_reference ? String(row.insurer_reference) : null,
          provider_response: row,
        }, { onConflict: "modela_case_id" });
      }
      const { data: cases } = await admin.from("insurance_service_cases").select("id,modela_case_id,kind,summary,status,insurer_reference,created_at,updated_at").eq("application_id", applicationId).order("created_at", { ascending: false });
      return json({ cases: cases || [], provider_count: rows.length, sandbox: true });
    }

    if (action === "advance-case") {
      const caseId = String((body as Record<string, unknown>).case_id || "");
      const nextStatus = String((body as Record<string, unknown>).next_status || "");
      if (!caseId || !["reviewing","information_required","sent_to_insurer","closed"].includes(nextStatus)) return json({ error: "case_id and a supported next_status are required." }, 400);
      const response = await call(BASE + "/orders/" + encodeURIComponent(app.modela_order_id) + "/advance-service-case", "POST", { case_id: caseId, next_status: nextStatus }, "dairiq-advance-case-" + caseId + "-" + nextStatus);
      const raw = await response.text();
      let result: Record<string, unknown> = {};
      try { result = JSON.parse(raw); } catch { result = { detail: raw.slice(0, 800) }; }
      if (!response.ok) return json({ error: "Modela sandbox case transition failed.", status: response.status, detail: result }, 502);
      await admin.from("insurance_service_cases").update({
        status: nextStatus, insurer_reference: result.insurer_reference ? String(result.insurer_reference) : null,
        provider_response: result, updated_at: new Date().toISOString(),
      }).eq("application_id", applicationId).eq("modela_case_id", caseId);
      return json({ case: result, sandbox: true });
    }

    if (action === "expire-order") {
      if (String(app.modela_status).toLowerCase() !== "active") return json({ error: "Only an active synthetic sandbox policy can be expired." }, 409);
      const response = await call(BASE + "/orders/" + encodeURIComponent(app.modela_order_id) + "/advance", "POST", { next_state: "expired" }, "dairiq-expire-order-" + app.modela_order_id);
      const raw = await response.text();
      let result: Record<string, unknown> = {};
      try { result = JSON.parse(raw); } catch { result = { detail: raw.slice(0, 800) }; }
      if (!response.ok) return json({ error: "Modela sandbox expiry transition failed.", status: response.status, detail: result }, 502);
      return json({ result, sandbox: true, cover_in_force: false });
    }

    return json({ error: "Unknown post-issuance action." }, 404);
  } catch (error) {
    console.error("[modela-post-issuance]", (error as Error).message);
    return json({ error: "Post-issuance request failed.", detail: (error as Error).message }, 500);
  }
});
