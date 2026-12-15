import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const MODELA_BASE = "https://sandbox.invalid/api/v1"; // Path template only; all outbound requests are routed by modelaFetch to MODELA_SANDBOX_BASE.
const MODELA_SANDBOX_BASE = (Deno.env.get("MODELA_SANDBOX_BASE_URL") || "https://www.modelainsurance.com/api/v1/sandbox").replace(/\/+$/, "");
const MODELA_SANDBOX_PARTNER = "dairiq";

// ---------------------------------------------------------------------------
// Token management: Modela uses bearer-token auth. The token is fetched on
// demand and cached in the database (module-level state is NOT shared across
// invocations). The cache row is a singleton keyed by a boolean PK.
// ---------------------------------------------------------------------------
async function getModelaToken(_supabase: ReturnType<typeof createClient>): Promise<{ token: string; sandbox: boolean; mock: boolean; error?: string }> {
  // This function is deployed to the staging Supabase project only.
  // Never fall back to production credentials or a production token cache.
  const environment = Deno.env.get("MODELA_ENVIRONMENT") || "staging";
  if (environment !== "staging") {
    return { token: "", sandbox: true, mock: false, error: "Staging Modela proxy refuses non-staging environment configuration." };
  }

  const sandboxKey = Deno.env.get("MODELA_SANDBOX_KEY");
  if (!sandboxKey) {
    return { token: "", sandbox: true, mock: false, error: "MODELA_SANDBOX_KEY is not configured for staging. No Modela request was sent." };
  }

  return { token: sandboxKey, sandbox: true, mock: false };
}

// ---------------------------------------------------------------------------
// Sandbox mock responses — clearly labelled, never presented as real.
// ---------------------------------------------------------------------------
function sandboxResponse(action: string, body?: unknown) {
  const mock: Record<string, unknown> = {
    sandbox: true,
    mock: true,
    message: "Modela API credentials are not configured. This is a labelled mock response — no real insurance transaction has been initiated.",
  };

  switch (action) {
    case "products":
      return {
        ...mock,
        products: [{
          id: "mock-livestock-001",
          name: "Geminia Livestock Insurance (Mock)",
          description: "Mock product — not available for real cover. Modela is in the IRA licensing process.",
          cover_options: [
            { id: "death", name: "Death cover", required: true },
            { id: "theft", name: "Theft cover", required: false },
            { id: "disease", name: "Disease cover", required: false },
          ],
          required_fields: [
            { name: "proposer_name", label: "Proposer full name", required: true, type: "text" },
            { name: "proposer_phone", label: "Proposer phone (Kenyan)", required: true, type: "tel" },
            { name: "proposer_email", label: "Proposer email", required: true, type: "email" },
            { name: "proposer_id", label: "National ID number", required: true, type: "text" },
            { name: "farm_name", label: "Farm name", required: true, type: "text" },
            { name: "farm_location", label: "Farm location", required: true, type: "text" },
            { name: "veterinary_name", label: "Veterinary surgeon name", required: true, type: "text" },
            { name: "veterinary_contact", label: "Veterinary contact", required: false, type: "text" },
          ],
          required_documents: [
            { type: "identity", label: "National ID / Identity document (PDF, max 1 MiB)", required: true },
            { type: "kra_pin", label: "KRA PIN certificate (PDF, max 1 MiB)", required: true },
            { type: "veterinary_health", label: "Veterinary health certificate (PDF, max 1 MiB)", required: true },
            { type: "signed_proposal", label: "Signed insurance proposal (PDF, max 1 MiB)", required: true },
            { type: "vaccination", label: "Vaccination records (PDF, max 1 MiB)", required: true },
          ],
        }],
      };
    case "identity":
      return { ...mock, identity: { partner_name: "DairiQ (Mock)", verified: false } };
    case "submit":
      return { ...mock, order_id: "mock-order-" + Date.now(), status: "submitted", reference: "mock-ref-" + Date.now() };
    case "request-quote":
      return { ...mock, quote: { reference: "mock-quote-" + Date.now(), status: "available", premium: 5000, modela_fee: 250, fee_tax: 37.5, total_payable: 5287.5, expiry: null } };
    case "pay":
      return { ...mock, payment: { reference: "mock-pay-" + Date.now(), status: "pending", message: "Mock M-Pesa prompt — no real charge" } };
    case "status":
      return { ...mock, status: "underwriting", order: { id: body, status: "underwriting" } };
    case "events":
      return { ...mock, events: [{ id: "mock-evt-1", type: "application_submitted", description: "Application submitted (mock)", occurred_at: new Date().toISOString() }] };
    default:
      return { ...mock, action };
  }
}

async function modelaFetch(auth: { token: string; sandbox: boolean; mock?: boolean }, input: string, init: RequestInit = {}): Promise<Response> {
  if (!auth.sandbox) return fetch(input, init);
  const parsed = new URL(input);
  let path = parsed.pathname.replace(/^\/api\/v1/, "").replace(/^\/insurance\/orders/, "/orders");
  path = path.replace(/\/+$/, "") || "/";
  const headers = new Headers(init.headers || {});
  headers.delete("Authorization");
  headers.set("X-Modela-Sandbox-Partner", MODELA_SANDBOX_PARTNER);
  headers.set("X-Modela-Sandbox-Key", auth.token);
  if (init.method?.toUpperCase() === "POST" && !headers.has("Idempotency-Key")) headers.set("Idempotency-Key", "dairiq-" + crypto.randomUUID());
  if (init.body && !headers.has("Content-Type") && !(init.body instanceof FormData)) headers.set("Content-Type", "application/json");
  return fetch(MODELA_SANDBOX_BASE + path, { ...init, headers });
}

// ---------------------------------------------------------------------------
// Partner UUID resolution: Modela's identity endpoint returns a partners
// array. We find the DairiQ partner and extract its UUID for use in order
// submission. The display name must never be sent as the partner identifier.
// ---------------------------------------------------------------------------
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function resolvePartnerUuid(auth: { token: string; sandbox: boolean; mock: boolean }): Promise<string> {
  const res = await modelaFetch(auth, `${MODELA_BASE}/insurance/orders/identity`, {
    headers: { Authorization: `Bearer ${auth.token}` },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Identity endpoint returned HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  const data = await res.json();
  const partners = Array.isArray(data.partners) ? data.partners : [];
  const dairiq = partners.find(
    (p: Record<string, unknown>) => String(p.name || "").toLowerCase().includes("dairiq"),
  );
  if (!dairiq) {
    throw new Error(`No DairiQ partner found in identity response. Partners: ${JSON.stringify(partners.map((p: Record<string, unknown>) => p.name))}`);
  }
  const uuid = String(dairiq.id || "");
  if (!uuid || !UUID_RE.test(uuid)) {
    throw new Error(`DairiQ partner ID is not a valid UUID: "${uuid}"`);
  }
  return uuid;
}

// ---------------------------------------------------------------------------
// Logging helper
// ---------------------------------------------------------------------------
async function logRequest(
  supabase: ReturnType<typeof createClient>,
  endpoint: string,
  method: string,
  applicationId: string | null,
  modelaOrderId: string | null,
  httpStatus: number | null,
  error: string | null,
  retryCount: number,
  processingStatus: string,
  responseTimeMs: number | null,
) {
  await supabase.rpc("log_integration_request", {
    p_api_endpoint: endpoint,
    p_request_method: method,
    p_application_id: applicationId,
    p_modela_order_id: modelaOrderId,
    p_http_status: httpStatus,
    p_error_details: error,
    p_retry_count: retryCount,
    p_processing_status: processingStatus,
    p_response_time_ms: responseTimeMs,
  });
}


// ---------------------------------------------------------------------------
// Synthetic sandbox lifecycle automation.
// Started only after a verified quote has been accepted and Modela has returned
// payment_pending. Every transition is read-before-write, idempotent, then
// independently verified with GET /orders/{id} before DairiQ is updated.
// This helper must never be used for production orders.
// ---------------------------------------------------------------------------
async function advanceSyntheticSandboxLifecycle(
  admin: ReturnType<typeof createClient>,
  auth: { token: string; sandbox: boolean; mock?: boolean },
  applicationId: string,
  orderId: string,
): Promise<void> {
  if (!auth.sandbox || auth.mock) throw new Error("Automatic lifecycle is restricted to the configured synthetic sandbox.");

  const nextState: Record<string, string> = {
    payment_pending: "payment_received",
    payment_received: "settlement_pending",
    settlement_pending: "issuance_pending",
    issuance_pending: "issued",
    issued: "active",
  };
  const applicationStatus: Record<string, string> = {
    payment_received: "PAYMENT_CONFIRMED",
    settlement_pending: "SETTLEMENT_PENDING",
    issuance_pending: "POLICY_ISSUANCE_PENDING",
    issued: "POLICY_ISSUANCE_PENDING",
    active: "POLICY_ISSUANCE_PENDING",
  };

  for (let step = 0; step < 5; step++) {
    const readStarted = Date.now();
    const orderRes = await modelaFetch(auth, `${MODELA_BASE}/insurance/orders/${orderId}/`, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    const orderRaw = await orderRes.text();
    let order: Record<string, unknown> = {};
    try { order = JSON.parse(orderRaw); } catch { order = { raw: orderRaw }; }
    await logRequest(admin, `GET /orders/${orderId}/ (automatic lifecycle preflight)`, "GET", applicationId, orderId, orderRes.status, orderRes.ok ? null : orderRaw.slice(0, 500), 0, orderRes.ok ? "COMPLETED" : "FAILED", Date.now() - readStarted);
    if (!orderRes.ok) throw new Error(`Modela lifecycle preflight failed (HTTP ${orderRes.status}).`);
    if (order.environment !== "sandbox" || order.synthetic !== true || order.cover_in_force !== false) {
      throw new Error("Modela order did not satisfy the required synthetic sandbox boundary; automatic progression stopped.");
    }

    const current = String(order.status || "").toLowerCase();
    if (current === "active") {
      console.log("[modela-proxy] Synthetic lifecycle completed; cover remains out of force.", { applicationId, orderId });
      return;
    }
    const target = nextState[current];
    if (!target) {
      // Exception outcomes and unexpected states are intentionally left for
      // the normal exception/recovery workflow rather than forced forward.
      console.log("[modela-proxy] Synthetic lifecycle paused at non-happy-path state.", { applicationId, orderId, current });
      return;
    }

    const advanceStarted = Date.now();
    const advanceRes = await modelaFetch(auth, `${MODELA_BASE}/insurance/orders/${orderId}/advance/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": `dairiq-insurance-auto-advance-${applicationId}-${target}`,
      },
      body: JSON.stringify({ next_state: target }),
    });
    const advanceRaw = await advanceRes.text();
    await logRequest(admin, `POST /orders/${orderId}/advance (automatic: ${target})`, "POST", applicationId, orderId, advanceRes.status, advanceRes.ok ? null : advanceRaw.slice(0, 1000), 0, advanceRes.ok ? "COMPLETED" : "FAILED", Date.now() - advanceStarted);
    if (!advanceRes.ok) throw new Error(`Modela sandbox transition to ${target} failed (HTTP ${advanceRes.status}): ${advanceRaw.slice(0, 300)}`);

    const verifyStarted = Date.now();
    const verifyRes = await modelaFetch(auth, `${MODELA_BASE}/insurance/orders/${orderId}/`, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    const verifyRaw = await verifyRes.text();
    let verified: Record<string, unknown> = {};
    try { verified = JSON.parse(verifyRaw); } catch { verified = { raw: verifyRaw }; }
    await logRequest(admin, `GET /orders/${orderId}/ (automatic lifecycle verification: ${target})`, "GET", applicationId, orderId, verifyRes.status, verifyRes.ok ? null : verifyRaw.slice(0, 500), 0, verifyRes.ok ? "COMPLETED" : "FAILED", Date.now() - verifyStarted);
    if (!verifyRes.ok || String(verified.status || "").toLowerCase() !== target ||
        verified.environment !== "sandbox" || verified.synthetic !== true || verified.cover_in_force !== false) {
      throw new Error(`Modela transition to ${target} could not be independently verified; DairiQ was not advanced.`);
    }

    const update: Record<string, unknown> = {
      status: applicationStatus[target],
      modela_status: target,
      modela_response: verified,
    };
    if (target === "payment_received") update.payment_confirmed_at = new Date().toISOString();
    const { error: updateError } = await admin.from("insurance_applications").update(update).eq("id", applicationId);
    if (updateError) throw new Error(`Modela confirmed ${target}, but DairiQ persistence failed: ${updateError.message}`);

    const { error: eventError } = await admin.rpc("record_insurance_event", {
      p_application_id: applicationId,
      p_event_type: target,
      p_event_description: "Modela synthetic sandbox state automatically verified as " + target,
      p_modela_status: target,
      p_event_data: verified,
    });
    if (eventError) throw new Error(`Modela confirmed ${target}, but the DairiQ lifecycle event could not be recorded: ${eventError.message}`);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return json({ error: "Authentication required" }, 401);
    }

    const token = authHeader.replace("Bearer ", "");
    const url = new URL(req.url);
    const rawPath = url.pathname;
    // Strip the function prefix — handle both /functions/v1/modela-proxy/connect and /connect
    const path = rawPath
      .replace(/^\/functions\/v1\/modela-proxy\/?/, "")
      .replace(/^\/modela-proxy\/?/, "");
    const segments = path.split("/").filter(Boolean);
    const body = await req.json().catch(() => ({}));
    const action = segments[0] || (body.action as string) || "";

    console.log("[modela-proxy] Request:", { rawPath, path, segments, action, bodyKeys: Object.keys(body) });

    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: `Bearer ${token}` } } },
    );

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: { user }, error: authErr } = await userClient.auth.getUser();
    if (authErr || !user) {
      return json({ error: "Invalid session" }, 401);
    }

    const startTime = Date.now();

    // --- Connection test: auth + identity + products in one call ---
    if (action === "connect") {
      const startTimeTotal = Date.now();
      const report: {
        authentication: { success: boolean; detail: string };
        identity: { success: boolean; detail: string; data?: Record<string, unknown> };
        products: { success: boolean; detail: string; count?: number; data?: unknown[] };
        connected: boolean;
        sandbox: boolean;
        timestamp: string;
        total_ms: number;
      } = {
        authentication: { success: false, detail: "" },
        identity: { success: false, detail: "" },
        products: { success: false, detail: "" },
        connected: false,
        sandbox: false,
        timestamp: new Date().toISOString(),
        total_ms: 0,
        debug: { rawPath, action, sandboxKeyConfigured: !!Deno.env.get("MODELA_SANDBOX_KEY") },
      };

      try {
        const auth = await getModelaToken(admin);

        if (!auth) {
          report.authentication.detail = "Staging sandbox authentication failed — check MODELA_SANDBOX_KEY";
          report.total_ms = Date.now() - startTimeTotal;
          try { await logRequest(admin, "connect (auth failed)", "POST", null, null, 401, "Auth failed", 0, "FAILED", report.total_ms); } catch {}
          return json({ ...report, connected: false }, 200);
        }

        if (auth.error) {
          report.authentication.detail = auth.error;
          report.total_ms = Date.now() - startTimeTotal;
          try { await logRequest(admin, "connect (auth error)", "POST", null, null, null, auth.error, 0, "FAILED", report.total_ms); } catch {}
          return json({ ...report, connected: false }, 200);
        }

        if (auth.mock) {
          report.authentication = { success: false, detail: "Sandbox mode — staging sandbox credentials are not configured" };
          report.identity = { success: false, detail: "Skipped (sandbox)" };
          report.products = { success: false, detail: "Skipped (sandbox)" };
          report.sandbox = true;
          report.total_ms = Date.now() - startTimeTotal;
          return json(report);
        }

        report.authentication = { success: true, detail: auth.sandbox ? "Modela sandbox key configured; using server-side sandbox headers" : "Authenticated successfully" };
        report.sandbox = auth.sandbox;

        // Step 2: Identity
        try {
          const idStart = Date.now();
          const idRes = await modelaFetch(auth, `${MODELA_BASE}/insurance/orders/identity`, {
            headers: { Authorization: `Bearer ${auth.token}` },
          });
          const idElapsed = Date.now() - idStart;
          const idText = await idRes.text();
          let idData: Record<string, unknown> = {};
          try { idData = JSON.parse(idText); } catch { idData = { raw: idText.slice(0, 200) }; }
          try { await logRequest(admin, "GET /insurance/orders/identity", "GET", null, null, idRes.status, idRes.ok ? null : idText.slice(0, 300), 0, idRes.ok ? "COMPLETED" : "FAILED", idElapsed); } catch {}

          if (idRes.ok) {
            report.identity = { success: true, detail: "Partner identity verified", data: idData };
          } else {
            report.identity = { success: false, detail: `Identity check failed (HTTP ${idRes.status}): ${idText.slice(0, 200)}` };
          }
        } catch (e) {
          report.identity = { success: false, detail: `Identity request error: ${(e as Error).message}` };
        }

        // Step 3: Products
        try {
          const prodStart = Date.now();
          const prodRes = await modelaFetch(auth, `${MODELA_BASE}/insurance/orders/products`, {
            headers: { Authorization: `Bearer ${auth.token}` },
          });
          const prodElapsed = Date.now() - prodStart;
          const prodText = await prodRes.text();
          let prodData: Record<string, unknown> = {};
          try { prodData = JSON.parse(prodText); } catch { prodData = { raw: prodText.slice(0, 200) }; }
          try { await logRequest(admin, "GET /insurance/orders/products", "GET", null, null, prodRes.status, prodRes.ok ? null : prodText.slice(0, 300), 0, prodRes.ok ? "COMPLETED" : "FAILED", prodElapsed); } catch {}

          if (prodRes.ok) {
            const products = Array.isArray(prodData) ? prodData : (Array.isArray(prodData.products) ? prodData.products : []);
            report.products = { success: true, detail: `Retrieved ${products.length} product(s)`, count: products.length, data: products };

            // Cache products — non-blocking, don't fail the test if caching has issues
            try {
              if (auth.sandbox) {
        // Staging must expose only the synthetic sandbox product; retain real products but hide them.
        await admin.from("insurance_products").update({ is_active: false }).neq("modela_product_id", "SYNTHETIC-LIVESTOCK");
      }
      for (const p of products) {
                const prod = p as Record<string, unknown>;
                await admin.from("insurance_products").upsert({
                  modela_product_id: String(prod.code || prod.id || prod.product_id),
                  name: String(prod.insurer ? `${prod.insurer} Livestock Insurance` : prod.name || "Insurance product"),
                  description: `Pricing: ${prod.pricing || "insurer_quote_required"}. Fee rate: ${prod.modela_fee_rate || "5%"}. Documents: ${Array.isArray(prod.document_kinds) ? prod.document_kinds.join(", ") : "—"}`,
                  cover_options: Array.isArray(prod.requirements) ? prod.requirements.filter((r: Record<string, unknown>) => String(r.path || "").startsWith("cover.")) : [],
                  required_fields: Array.isArray(prod.requirements) ? prod.requirements : [],
                  required_documents: Array.isArray(prod.document_kinds) ? prod.document_kinds.map((d: string) => ({ type: d, label: d, required: true })) : [],
                  is_active: auth.sandbox ? String(prod.code || prod.id || prod.product_id) === "SYNTHETIC-LIVESTOCK" : true,
                  raw: prod,
                  cached_at: new Date().toISOString(),
                }, { onConflict: "modela_product_id" });
              }
            } catch (cacheErr) {
              console.error("[modela-proxy] Product caching failed:", (cacheErr as Error).message);
            }
          } else {
            report.products = { success: false, detail: `Product discovery failed (HTTP ${prodRes.status}): ${prodText.slice(0, 200)}` };
          }
        } catch (e) {
          report.products = { success: false, detail: `Products request error: ${(e as Error).message}` };
        }

        report.connected = report.authentication.success && report.identity.success && report.products.success;
        report.total_ms = Date.now() - startTimeTotal;
        return json(report);
      } catch (e) {
        report.authentication = { success: false, detail: `Unexpected error: ${(e as Error).message}` };
        report.total_ms = Date.now() - startTimeTotal;
        return json(report, 200);
      }
    }

    // --- Products (no ownership check needed; cached catalogue) ---
    if (action === "products") {
      const auth = await getModelaToken(admin);
      if (!auth || auth.error) return json({ error: auth?.error || "Modela sandbox authentication failed" }, 503);

      if (auth.mock) {
        const mock = sandboxResponse("products");
        return json(mock);
      }

      const res = await modelaFetch(auth, `${MODELA_BASE}/insurance/orders/products`, {
        headers: { Authorization: `Bearer ${auth.token}` },
      });
      const elapsed = Date.now() - startTime;
      await logRequest(admin, "GET /insurance/orders/products", "GET", null, null, res.status, null, 0, res.ok ? "COMPLETED" : "FAILED", elapsed);

      if (!res.ok) {
        const errText = await res.text();
        return json({ error: "Failed to retrieve products", detail: errText.slice(0, 300) }, 502);
      }

      const data = await res.json();
      const products = Array.isArray(data) ? data : (Array.isArray(data.products) ? data.products : []);
      if (auth.sandbox) {
        // Staging must expose only the synthetic sandbox product; retain real products but hide them.
        await admin.from("insurance_products").update({ is_active: false }).neq("modela_product_id", "SYNTHETIC-LIVESTOCK");
      }
      for (const p of products) {
        const prod = p as Record<string, unknown>;
        await admin.from("insurance_products").upsert({
          modela_product_id: String(prod.code || prod.id || prod.product_id),
          name: String(prod.insurer ? `${prod.insurer} Livestock Insurance` : prod.name || "Insurance product"),
          description: `Pricing: ${prod.pricing || "insurer_quote_required"}. Fee rate: ${prod.modela_fee_rate || "5%"}. Documents: ${Array.isArray(prod.document_kinds) ? prod.document_kinds.join(", ") : "—"}`,
          cover_options: Array.isArray(prod.requirements) ? prod.requirements.filter((r: Record<string, unknown>) => String(r.path || "").startsWith("cover.")) : [],
          required_fields: Array.isArray(prod.requirements) ? prod.requirements : [],
          required_documents: Array.isArray(prod.document_kinds) ? prod.document_kinds.map((d: string) => ({ type: d, label: d, required: true })) : [],
          is_active: auth.sandbox ? String(prod.code || prod.id || prod.product_id) === "SYNTHETIC-LIVESTOCK" : true,
          raw: prod,
          cached_at: new Date().toISOString(),
        }, { onConflict: "modela_product_id" });
      }

      return json({ products, sandbox: auth.sandbox, synthetic: auth.sandbox, cover_in_force: false });
    }

    // --- Identity verification (admin connection test) ---
    if (action === "identity") {
      const auth = await getModelaToken(admin);
      if (!auth || auth.error) return json({ error: auth?.error || "Modela sandbox authentication failed", connected: false }, 503);
      if (auth.mock) return json({ ...sandboxResponse("identity"), connected: false, sandbox: true });

      const res = await modelaFetch(auth, `${MODELA_BASE}/insurance/orders/identity`, {
        headers: { Authorization: `Bearer ${auth.token}` },
      });
      const elapsed = Date.now() - startTime;
      await logRequest(admin, "GET /insurance/orders/identity", "GET", null, null, res.status, null, 0, res.ok ? "COMPLETED" : "FAILED", elapsed);

      if (!res.ok) {
        const errText = await res.text();
        return json({ error: "Identity check failed", detail: errText.slice(0, 300), connected: false }, 502);
      }

      const data = await res.json();
      return json({ ...data, connected: true, sandbox: auth.sandbox, synthetic: auth.sandbox, cover_in_force: false });
    }

    // --- All other actions require an application_id ---
    const applicationId = body.application_id || segments[1] || null;
    if (!applicationId && ["submit", "upload", "request-quote", "pay", "status", "events", "advance"].includes(action)) {
      return json({ error: "application_id is required" }, 400);
    }

    // Verify the caller owns this application (or is a platform admin)
    if (applicationId) {
      const { data: app, error: appErr } = await userClient.rpc("get_insurance_application", { p_application_id: applicationId });
      if (appErr || !app || (Array.isArray(app) && app.length === 0)) {
        return json({ error: "Application not found or access denied", debug: { action, rawPath, applicationId } }, 403);
      }
    }

    // --- Submit application ---
    if (action === "submit") {
      const auth = await getModelaToken(admin);
      if (!auth) return json({ error: "Modela authentication failed" }, 502);

      // Get the application data
      const { data: appRow } = await admin
        .from("insurance_applications")
        .select("*")
        .eq("id", applicationId)
        .maybeSingle();

      if (!appRow) return json({ error: "Application not found" }, 404);

      // Get the animals
      const { data: animals } = await admin
        .from("insurance_application_animals")
        .select("*")
        .eq("application_id", applicationId)
        .order("sequence");

      if (auth.mock) {
        const mock = sandboxResponse("submit", applicationId) as Record<string, unknown>;
        const mockOrderId = mock.order_id as string;
        await admin.from("insurance_applications").update({
          modela_order_id: mockOrderId,
          status: "SUBMITTED",
          modela_status: "submitted",
          submitted_at: new Date().toISOString(),
        }).eq("id", applicationId);
        await admin.rpc("record_insurance_event", {
          p_application_id: applicationId,
          p_event_type: "application_submitted",
          p_event_description: "Application submitted (sandbox mock)",
          p_modela_status: "submitted",
          p_event_data: mock,
        });
        return json(mock);
      }

      // Resolve the partner UUID from the identity endpoint.
      // Modela requires a UUID here — the display name is not accepted.
      let partnerUuid = "";
      try {
        partnerUuid = await resolvePartnerUuid(auth);
      } catch (e) {
        console.error("[modela-proxy] Partner UUID resolution failed:", (e as Error).message);
        return json({ error: `Could not resolve partner UUID: ${(e as Error).message}` }, 502);
      }

      // Map the stored DB JSON objects into the structure Modela expects.
      // The entire form data goes under "application"; top-level fields are
      // partner (UUID), product (code), and application (nested object).
      const proposer = (appRow.proposer || {}) as Record<string, unknown>;
      const farmDetails = (appRow.farm_details || {}) as Record<string, unknown>;
      const veterinary = (appRow.veterinary || {}) as Record<string, unknown>;
      const riskHistory = (appRow.risk_history || {}) as Record<string, unknown>;
      const cover = (appRow.cover || {}) as Record<string, unknown>;
      const declarations = (appRow.declarations || {}) as Record<string, unknown>;

      // Convert yes/no strings to booleans for Modela BooleanField fields.
      const toBool = (v: unknown): boolean => v === true || v === "yes" || v === "Yes" || v === "true";

      // Map risk_history field names from DB storage to Modela schema.
      // The DB uses short names; Modela uses the full schema names from the
      // product requirements response. Boolean fields must be actual booleans.
      const riskHistoryMapped: Record<string, unknown> = {
        animals_healthy: toBool(riskHistory.animals_healthy),
        health_details: riskHistory.health_details || "",
        disease_on_farm_last_12_months: toBool(riskHistory.disease_on_farm),
        disease_details: riskHistory.disease_details || "",
        treatment_records_kept: toBool(riskHistory.treatment_records_kept),
        losses_last_24_months: riskHistory.losses_last_24_months || "",
        previous_claims: riskHistory.previous_claims || "",
        vaccinations: riskHistory.vaccinations || "",
        purchase_distance_km: riskHistory.purchase_distance_km != null ? Number(riskHistory.purchase_distance_km) : 0,
        other_uninsured_animals: riskHistory.other_uninsured_animals || "",
        reason_uninsured: riskHistory.reason_uninsured || "",
        additional_disclosures: riskHistory.additional_disclosures || "",
      };

      // Map cover: DB stores extension flags, Modela expects a list of extension strings.
      const extensions: string[] = [];
      if (cover.extension_theft) extensions.push("theft");
      if (cover.extension_transit) extensions.push("transit");
      if (cover.extension_calving) extensions.push("calving");

      // Map declaration fields to Modela schema names. Booleans must be actual booleans.
      const declarationMapped: Record<string, unknown> = {
        accepted: toBool(declarations.confirmed),
        sharing_with_geminia: toBool(declarations.consent),
        accepted_at: declarations.consent_timestamp,
        accepted_by: declarations.accepted_by || "",
        capacity: declarations.capacity || "",
      };

      let payload: Record<string, unknown> = {
        partner: partnerUuid,
        product: auth.sandbox ? "SYNTHETIC-LIVESTOCK" : appRow.modela_product_id,
        application: {
          proposer: {
            name: proposer.name || "",
            kra_pin: proposer.kra_pin || "",
            postal_address: proposer.postal_address || "",
            email: proposer.email || "",
            phone: proposer.phone || "",
            group_name: proposer.group_name || "",
          },
          farm: {
            location: farmDetails.location || "",
            years_operating: farmDetails.years_operating != null ? Number(farmDetails.years_operating) : 0,
            handling_facilities: farmDetails.handling_facilities || "",
            manager_name: farmDetails.manager_name || "",
            manager_phone: farmDetails.manager_phone || "",
          },
          animals: (animals || []).map((a: Record<string, unknown>) => ({
            reference: a.reference || a.tag || "",
            identification: a.tag || "",
            breed: a.breed || "",
            age_months: a.age_months != null ? Number(a.age_months) : 0,
            value: a.declared_value != null ? Number(a.declared_value) : 0,
          })),
          veterinary: {
            name: veterinary.name || "",
            address: veterinary.address || "",
            phone: veterinary.phone || "",
            last_visit: veterinary.last_visit || "",
            distance_km: veterinary.distance_km != null ? Number(veterinary.distance_km) : 0,
          },
          risk_history: riskHistoryMapped,
          cover: {
            start: cover.start || "",
            end: cover.end || "",
            extensions,
          },
          declaration: declarationMapped,
        },
      };

      if (auth.sandbox) {
        const syntheticRef = String(applicationId).replace(/[^a-zA-Z0-9-]/g, "").slice(0, 32);
        payload = { partner_reference: "SYN-FARMER-" + syntheticRef, animal_reference: "SYN-COW-" + syntheticRef, insurer_premium: "10000.00" };
      }

      const res = await modelaFetch(auth, `${MODELA_BASE}/insurance/orders/`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${auth.token}`,
          "Content-Type": "application/json",
          "Idempotency-Key": appRow.idempotency_key,
        },
        body: JSON.stringify(payload),
      });

      const elapsed = Date.now() - startTime;
      const resText = await res.text();
      let resData: Record<string, unknown> = {};
      try { resData = JSON.parse(resText); } catch { resData = { raw: resText }; }

      // Store the full error body (not truncated) for diagnostics.
      await logRequest(admin, "POST /insurance/orders/", "POST", applicationId, resData.order_id as string || null, res.status, res.ok ? null : resText.slice(0, 2000), 0, res.ok ? "COMPLETED" : "FAILED", elapsed);

      if (!res.ok) {
        // Return the full structured error so the frontend can display per-field diagnostics.
        return json({ error: "Modela rejected the application", detail: resText.slice(0, 1000), status: res.status, field_errors: resData }, 502);
      }

      const orderId = resData.order_id as string || resData.id as string;
      await admin.from("insurance_applications").update({
        modela_order_id: orderId,
        status: "SUBMITTED",
        modela_status: resData.status as string || "submitted",
        submitted_at: new Date().toISOString(),
        modela_response: resData,
      }).eq("id", applicationId);

      await admin.rpc("record_insurance_event", {
        p_application_id: applicationId,
        p_event_type: "application_submitted",
        p_event_description: "Application submitted to Modela",
        p_modela_status: resData.status as string || "submitted",
        p_event_data: resData,
      });

      return json({ ...resData, sandbox: auth.sandbox, synthetic: auth.sandbox, cover_in_force: false });
    }

    // --- Upload document ---
    if (action === "upload") {
      const auth = await getModelaToken(admin);
      if (!auth) return json({ error: "Modela authentication failed" }, 502);

      const { document_id } = body;
      if (!document_id) return json({ error: "document_id is required" }, 400);

      const { data: appRow } = await admin.from("insurance_applications").select("modela_order_id, status").eq("id", applicationId).maybeSingle();
      if (!appRow?.modela_order_id) return json({ error: "Application must be submitted before uploading documents" }, 400);

      const { data: docRow } = await admin.from("insurance_documents").select("file_path, file_name, document_type, upload_status, modela_idempotency_key").eq("id", document_id).maybeSingle();
      if (!docRow) return json({ error: "Document not found" }, 404);

      const docType = docRow.document_type || "signed_proposal";

      // Prevent concurrent uploads: if this document is already being
      // uploaded, reject the duplicate call. This guards against
      // double-clicks and race conditions without blocking legitimate
      // retries of a previously failed upload.
      if (docRow.upload_status === "uploading") {
        return json({ error: "This document is already being uploaded. Please wait for the current upload to complete." }, 409);
      }

      // Generate an idempotency key on first upload; reuse on retry.
      // The key persists against the document record so repeated calls
      // for the same document (e.g. after a transient failure) send the
      // same key — Modela deduplicates.
      let idempotencyKey = docRow.modela_idempotency_key as string | null;
      if (!idempotencyKey) {
        idempotencyKey = `${document_id}-upload-${crypto.randomUUID()}`;
        await admin.from("insurance_documents")
          .update({ modela_idempotency_key: idempotencyKey })
          .eq("id", document_id);
      }

      // Mark as uploading so the frontend can show progress.
      await admin.from("insurance_documents").update({ upload_status: "uploading", rejection_reason: null }).eq("id", document_id);

      // Download the file from storage
      const { data: fileData, error: downloadErr } = await admin.storage.from("insurance-documents").download(docRow.file_path);
      if (downloadErr || !fileData) {
        await admin.from("insurance_documents").update({ upload_status: "pending" }).eq("id", document_id);
        return json({ error: "Could not read the stored document" }, 500);
      }

      if (auth.mock) {
        const mock = sandboxResponse("upload");
        await admin.from("insurance_documents").update({
          modela_document_id: "mock-doc-" + Date.now(),
          uploaded_to_modela_at: new Date().toISOString(),
          upload_status: "confirmed",
          rejection_reason: null,
        }).eq("id", document_id);
        return json(mock);
      }

      // Sandbox accepts only Modela's fixed synthetic PDF fixture. Keep the
      // farmer's original document in its existing storage path, but fetch
      // and retain the exact Modela fixture separately for the sandbox upload.
      // Production continues to upload the farmer-provided PDF unchanged.
      let modelaFile: Blob = fileData;
      let modelaFileName = docRow.file_name;
      let fixtureStoragePath: string | null = null;

      if (auth.sandbox) {
        const fixtureStartedAt = Date.now();
        const fixtureRes = await modelaFetch(auth, `${MODELA_BASE}/insurance/orders/document-fixture`);
        if (!fixtureRes.ok) {
          const fixtureError = await fixtureRes.text();
          await admin.from("insurance_documents").update({ upload_status: "pending" }).eq("id", document_id);
          await logRequest(admin, "GET /orders/document-fixture", "GET", applicationId, appRow.modela_order_id, fixtureRes.status, fixtureError.slice(0, 500), 0, "FAILED", Date.now() - fixtureStartedAt);
          return json({ error: "Could not retrieve Modela's synthetic document fixture", status: fixtureRes.status }, 502);
        }

        const fixtureBytes = await fixtureRes.arrayBuffer();
        const fixtureHeader = new Uint8Array(fixtureBytes.slice(0, 5));
        const fixtureSignature = new TextDecoder().decode(fixtureHeader);
        if (fixtureSignature !== "%PDF-" || fixtureBytes.byteLength === 0 || fixtureBytes.byteLength > 1024 * 1024) {
          await admin.from("insurance_documents").update({ upload_status: "pending" }).eq("id", document_id);
          await logRequest(admin, "GET /orders/document-fixture", "GET", applicationId, appRow.modela_order_id, fixtureRes.status, "Fixture response was not a valid PDF within 1 MiB", 0, "FAILED", Date.now() - fixtureStartedAt);
          return json({ error: "Modela returned an invalid or oversized synthetic PDF fixture" }, 502);
        }

        fixtureStoragePath = `sandbox-fixtures/${applicationId}/${document_id}.pdf`;
        const fixtureBlob = new Blob([fixtureBytes], { type: "application/pdf" });
        const { error: fixtureStoreError } = await admin.storage.from("insurance-documents").upload(
          fixtureStoragePath,
          fixtureBlob,
          { contentType: "application/pdf", upsert: true },
        );
        if (fixtureStoreError) {
          await admin.from("insurance_documents").update({ upload_status: "pending" }).eq("id", document_id);
          return json({ error: "Could not securely retain Modela's synthetic fixture in staging storage" }, 500);
        }

        await logRequest(admin, "GET /orders/document-fixture", "GET", applicationId, appRow.modela_order_id, fixtureRes.status, null, 0, "COMPLETED", Date.now() - fixtureStartedAt);
        modelaFile = fixtureBlob;
        modelaFileName = `modela-synthetic-${docType}.pdf`;
      }

      // Upload multipart form data with the document kind and persisted
      // idempotency key. Content-Type is omitted so fetch sets the boundary.
      console.log("[modela-proxy] Upload kind:", docType, "file_name:", modelaFileName, "order_id:", appRow.modela_order_id, "sandbox:", auth.sandbox);
      const formData = new FormData();
      formData.append("file", modelaFile, modelaFileName);
      formData.append("kind", docType);

      const res = await modelaFetch(auth, `${MODELA_BASE}/insurance/orders/${appRow.modela_order_id}/documents/`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${auth.token}`,
          "Idempotency-Key": idempotencyKey,
        },
        body: formData,
      });

      const elapsed = Date.now() - startTime;
      const resText = await res.text();
      let resData: Record<string, unknown> = {};
      try { resData = JSON.parse(resText); } catch { resData = { raw: resText }; }

      await logRequest(admin, `POST /insurance/orders/${appRow.modela_order_id}/documents/`, "POST", applicationId, appRow.modela_order_id, res.status, res.ok ? null : resText.slice(0, 300), 0, res.ok ? "COMPLETED" : "FAILED", elapsed);

      if (!res.ok) {
        const reason = (resData.detail as string) || (resData.error as string) || resText.slice(0, 300);
        // Reset to pending so the user can retry. The idempotency key is
        // preserved so a retry sends the same key — Modela deduplicates.
        await admin.from("insurance_documents").update({
          upload_status: "pending",
          rejection_reason: reason,
        }).eq("id", document_id);
        return json({ error: "Document upload failed", detail: reason, document_type: docType }, 502);
      }

      const docId = resData.document_id as string || resData.id as string;
      await admin.from("insurance_documents").update({
        modela_document_id: docId,
        uploaded_to_modela_at: new Date().toISOString(),
        upload_status: "confirmed",
        rejection_reason: null,
      }).eq("id", document_id);

      return json({ ...resData, sandbox: auth.sandbox, synthetic: auth.sandbox, cover_in_force: false, document_type: docType, source_document_retained: true, fixture_stored: !!fixtureStoragePath });
    }

    // --- Request quote ---
    if (action === "request-quote") {
      const { data: appRow } = await admin.from("insurance_applications")
        .select("modela_order_id, quote_idempotency_key, status, quote_requested_at, unsigned_proposal_path, proposal_signed, payment_initiated_at, payment_confirmed_at")
        .eq("id", applicationId)
        .maybeSingle();
      if (!appRow?.modela_order_id) return json({ error: "Application must be submitted first" }, 400);

      // Payment initiation/confirmation permanently closes the quote-request journey.
      if (appRow.payment_confirmed_at || appRow.payment_initiated_at) {
        return json({ error: "Payment has already been initiated or confirmed for this application. A new quote cannot be requested." }, 409);
      }

      // Prevent duplicate requests: resume an accepted in-flight request without POSTing again.
      if (appRow.status === "QUOTE_PENDING" || appRow.status === "UNDERWRITING") {
        // A previously accepted request is resumable, never submit a second POST.
        let acceptedAt: string | null = null;
        const { data: priorRequest } = await admin.from("integration_log")
          .select("request_timestamp")
          .eq("application_id", applicationId)
          .eq("request_method", "POST")
          .gte("http_status", 200).lt("http_status", 300)
          .ilike("api_endpoint", "%request-quote%")
          .order("request_timestamp", { ascending: false }).limit(1).maybeSingle();
        acceptedAt = priorRequest?.request_timestamp || null;
        if (!appRow.quote_requested_at && acceptedAt) {
          await admin.from("insurance_applications").update({ quote_requested_at: acceptedAt }).eq("id", applicationId);
        }
        return json({
          accepted: true,
          existing_request: true,
          resumable: !!(appRow.quote_requested_at || acceptedAt),
          status: appRow.status,
          quote_requested_at: appRow.quote_requested_at || acceptedAt,
          message: "The existing quote request has already been accepted. Continuing status checks; no duplicate request was sent.",
          poll_interval_ms: 15000,
        }, 202);
      }

      const quoteRequestableStatuses = ["SUBMITTED", "ADDITIONAL_INFO_REQUIRED", "REJECTED", "FAILED"];
      if (!quoteRequestableStatuses.includes(String(appRow.status))) {
        return json({ error: "This application is not in a state where a quote can be requested.", status: appRow.status }, 409);
      }

      // Gate quote requests on mandatory document uploads. Modela rejects quote
      // requests that are missing any of the required document kinds, so we
      // check up front and return the list of missing types to the client.
      const requiredDocTypes = ["identity", "kra_pin", "veterinary_health", "signed_proposal", "vaccination"];
      const { data: confirmedDocs } = await admin.from("insurance_documents")
        .select("document_type")
        .eq("application_id", applicationId)
        .eq("upload_status", "confirmed");
      const confirmedTypes = new Set((confirmedDocs || []).map((d) => d.document_type));
      const missingDocs = requiredDocTypes.filter((t) => !confirmedTypes.has(t));
      if (missingDocs.length > 0 || !appRow.proposal_signed || !appRow.unsigned_proposal_path) {
        return json({
          error: "Generate and save the unsigned proposal, upload the signed proposal and all four supporting documents, and wait for all five to be confirmed before requesting a quote.",
          missing_documents: missingDocs,
        }, 400);
      }

      // Do not request Modela credentials for expired, paid or otherwise ineligible applications.
      const auth = await getModelaToken(admin);
      if (!auth || auth.error) return json({ error: auth?.error || "Modela authentication failed" }, 502);

      // Atomically claim the quote request before making the external request.
      const { data: quoteClaim, error: quoteClaimError } = await admin.from("insurance_applications")
        .update({ status: "UNDERWRITING", modela_status: "quote_request_pending", quote_requested_at: new Date().toISOString() })
        .eq("id", applicationId)
        .eq("status", appRow.status)
        .is("payment_initiated_at", null)
        .is("payment_confirmed_at", null)
        .select("id")
        .maybeSingle();
      if (quoteClaimError) return json({ error: "Could not reserve the quote request safely." }, 500);
      if (!quoteClaim) return json({ error: "The application changed state. Refresh before requesting a quote." }, 409);

      // Generate an idempotency key on first request; reuse on retry.
      // The key persists against the application so repeated clicks or
      // failed-then-retried requests reuse the same key.
      let idempotencyKey = appRow.quote_idempotency_key as string | null;
      if (!idempotencyKey) {
        idempotencyKey = `${applicationId}-quote-${Date.now()}-${crypto.randomUUID()}`;
        await admin.from("insurance_applications")
          .update({ quote_idempotency_key: idempotencyKey })
          .eq("id", applicationId);
      }

      if (auth.mock) {
        const mock = sandboxResponse("request-quote") as Record<string, unknown>;
        const q = mock.quote as Record<string, unknown>;
        await admin.from("insurance_quotes").insert({
          application_id: applicationId,
          quote_reference: q.reference as string,
          status: "AVAILABLE",
          premium: q.premium as number,
          modela_fee: q.modela_fee as number,
          fee_tax: q.fee_tax as number,
          total_payable: q.total_payable as number,
          insurer_response: mock,
          responded_at: new Date().toISOString(),
        });
        await admin.from("insurance_applications").update({
          status: "QUOTATION_AVAILABLE",
          modela_status: "quotation_available",
          quote_requested_at: new Date().toISOString(),
        }).eq("id", applicationId);
        await admin.rpc("record_insurance_event", {
          p_application_id: applicationId,
          p_event_type: "quotation_available",
          p_event_description: "Quotation available (sandbox mock)",
          p_modela_status: "quotation_available",
          p_event_data: mock,
        });
        return json(mock);
      }

      const res = await modelaFetch(auth, `${MODELA_BASE}/insurance/orders/${appRow.modela_order_id}/request-quote/`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${auth.token}`,
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
      });

      const elapsed = Date.now() - startTime;
      const resText = await res.text();
      let resData: Record<string, unknown> = {};
      try { resData = JSON.parse(resText); } catch { resData = { raw: resText }; }

      // Store the full error body for diagnostics.
      await logRequest(admin, `POST /insurance/orders/${appRow.modela_order_id}/request-quote/`, "POST", applicationId, appRow.modela_order_id, res.status, res.ok ? null : resText.slice(0, 2000), 0, res.ok ? "COMPLETED" : "FAILED", elapsed);

      if (!res.ok) {
        // Reset status so the user can retry. The idempotency key is preserved
        // so a retry sends the same key — Modela deduplicates.
        await admin.from("insurance_applications").update({
          status: "SUBMITTED",
          quote_requested_at: null,
        }).eq("id", applicationId).eq("status", "UNDERWRITING").is("payment_initiated_at", null).is("payment_confirmed_at", null);
        const missingDocs = resData.missing_documents as string[] | undefined;
        return json({ error: "Quote request failed", detail: resText.slice(0, 1000), status: res.status, field_errors: resData, missing_documents: missingDocs }, 502);
      }

      // Determine the application lifecycle state from Modela's actual response.
      // Do NOT assume HTTP 200 means the insurer has completed underwriting.
      const modelaStatus = String(
        resData.status || resData.quote_status || resData.carrier_request_status || ""
      ).toLowerCase();
      let newStatus = "UNDERWRITING";
      let eventDescription = auth.sandbox
        ? "Synthetic quote request accepted by Modela sandbox; awaiting quote data"
        : "Quote request submitted to insurer, underwriting in progress";      let eventType = "quote_requested";

      if (modelaStatus.includes("available") || modelaStatus.includes("ready") || resData.quote || resData.premium != null) {
        newStatus = "QUOTATION_AVAILABLE";
        eventDescription = "Insurer quotation received";
        eventType = "quotation_available";
      } else if (modelaStatus.includes("additional") || modelaStatus.includes("info")) {
        newStatus = "ADDITIONAL_INFO_REQUIRED";
        eventDescription = "Insurer requires additional information";
        eventType = "additional_info_required";
      } else if (modelaStatus.includes("rejected") || modelaStatus.includes("declined")) {
        newStatus = "REJECTED";
        eventDescription = "Insurer rejected the application";
        eventType = "quote_rejected";
      } else if (modelaStatus.includes("failed")) {
        newStatus = "FAILED";
        eventDescription = "Quote request failed";
        eventType = "quote_failed";
      }

      // Store the quote only if one was actually returned.
      if (newStatus === "QUOTATION_AVAILABLE") {
        const quote = resData.quote || resData;
        await admin.from("insurance_quotes").insert({
          application_id: applicationId,
          quote_reference: quote.reference || null,
          modela_quote_ref: quote.reference || quote.quote_ref || null,
          status: "AVAILABLE",
          insurer_name: quote.insurer_name || null,
          premium: quote.premium || null,
          modela_fee: quote.modela_fee || quote.fee || null,
          fee_tax: quote.fee_tax || quote.tax || null,
          total_payable: quote.total_payable || quote.total || null,
          exclusions: quote.exclusions || [],
          policy_conditions: quote.policy_conditions || {},
          quote_expiry: quote.expiry || null,
          insurer_response: resData,
          responded_at: new Date().toISOString(),
        });
      }

      const { error: lifecycleUpdateError } = await admin.from("insurance_applications").update({
        status: newStatus,
        modela_status: modelaStatus || newStatus.toLowerCase(),
      }).eq("id", applicationId).eq("status", "UNDERWRITING").is("payment_initiated_at", null).is("payment_confirmed_at", null);
      if (lifecycleUpdateError) {
        console.error("[modela-proxy] Quote lifecycle persistence failed:", lifecycleUpdateError.message);
        return json({ error: "Quote request was accepted but application state could not be saved", accepted: true, detail: lifecycleUpdateError.message }, 500);
      }

      await admin.rpc("record_insurance_event", {
        p_application_id: applicationId,
        p_event_type: eventType,
        p_event_description: eventDescription,
        p_modela_status: modelaStatus || newStatus.toLowerCase(),
        p_event_data: resData,
      });

      return json({
        ...resData,
        sandbox: auth.sandbox,
        synthetic: auth.sandbox,
        cover_in_force: auth.sandbox ? false : resData.cover_in_force === true,
        application_status: newStatus,
        modela_status: modelaStatus || "underwriting",
        quote_available: newStatus === "QUOTATION_AVAILABLE",
        poll_interval_ms: newStatus === "QUOTATION_AVAILABLE" ? 0 : 15000,
      }, res.status === 202 ? 202 : 200);
    }

    // --- Pay (accept quote and trigger M-Pesa) ---
    if (action === "pay") {
      const { accepted_total, fee_accepted, partner_fee_accepted = true, terms_accepted, accepted_quote_ref } = body;
      if (accepted_total == null || fee_accepted == null || terms_accepted == null || !accepted_quote_ref) {
        return json({ error: "Missing required payment fields: accepted_total, fee_accepted, terms_accepted, accepted_quote_ref" }, 400);
      }

      const { data: appRow } = await admin.from("insurance_applications")
        .select("modela_order_id,status,modela_status,payment_initiated_at,payment_confirmed_at")
        .eq("id", applicationId).maybeSingle();
      if (!appRow?.modela_order_id) return json({ error: "Application must be submitted first" }, 400);
      if (appRow.payment_confirmed_at || appRow.payment_initiated_at ||
          ["PAYMENT_CONFIRMED", "SETTLEMENT_PENDING", "POLICY_ISSUANCE_PENDING", "POLICY_ISSUED", "ACTIVE", "EXPIRED", "CANCELLED"].includes(String(appRow.status))) {
        return json({ error: "Payment has already been initiated or confirmed, or this application is no longer payable." }, 409);
      }
      if (appRow.status !== "QUOTATION_AVAILABLE") {
        return json({ error: "The application is not awaiting quote acceptance.", status: appRow.status }, 409);
      }

      const { data: quote, error: quoteError } = await admin.from("insurance_quotes")
        .select("id,modela_quote_ref,quote_reference,status,total_payable")
        .eq("application_id", applicationId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (quoteError || !quote || quote.status !== "AVAILABLE") {
        return json({ error: "No available persisted quote was found for acceptance." }, 409);
      }
      const persistedQuoteRef = String(quote.modela_quote_ref || quote.quote_reference || "");
      const acceptedTotal = Number(accepted_total);
      const persistedTotal = Number(quote.total_payable);
      if (!persistedQuoteRef || persistedQuoteRef !== String(accepted_quote_ref) ||
          !Number.isFinite(acceptedTotal) || !Number.isFinite(persistedTotal) ||
          Math.round(acceptedTotal * 100) !== Math.round(persistedTotal * 100)) {
        return json({ error: "Accepted quote reference or total does not match the latest available quote." }, 409);
      }

      const auth = await getModelaToken(admin);
      if (!auth || auth.error) return json({ error: auth?.error || "Modela authentication failed" }, 502);

      // Atomically reserve this application’s single payment attempt before calling Modela.
      const paymentStartedAt = new Date().toISOString();
      const { data: paymentClaim, error: paymentClaimError } = await admin.from("insurance_applications")
        .update({ status: "PAYMENT_INITIATED", modela_status: "payment_initiation_pending", payment_initiated_at: paymentStartedAt, quote_accepted_at: paymentStartedAt })
        .eq("id", applicationId)
        .eq("status", "QUOTATION_AVAILABLE")
        .is("payment_initiated_at", null)
        .is("payment_confirmed_at", null)
        .select("id")
        .maybeSingle();
      if (paymentClaimError) return json({ error: "Could not reserve the payment attempt safely." }, 500);
      if (!paymentClaim) return json({ error: "A payment attempt has already started or the quote is no longer payable." }, 409);

      if (auth.mock) {
        const mock = sandboxResponse("pay") as Record<string, unknown>;
        const payment = mock.payment as Record<string, unknown>;
        await admin.from("insurance_quotes").update({
          accepted_total: persistedTotal,
          fee_accepted: true,
          partner_fee_accepted: true,
          terms_accepted: true,
          accepted_quote_ref: persistedQuoteRef,
          accepted_at: paymentStartedAt,
        }).eq("id", quote.id);
        await admin.from("insurance_quotes").update({ status: "ACCEPTED" })
          .eq("id", quote.id).eq("status", "AVAILABLE");
        await admin.rpc("record_insurance_event", {
          p_application_id: applicationId,
          p_event_type: "payment_initiated",          p_event_description: "M-Pesa prompt sent (sandbox mock)",
          p_modela_status: "payment_initiated",
          p_event_data: mock,
        });
        return json(mock);
      }

      const res = await modelaFetch(auth, `${MODELA_BASE}/insurance/orders/${appRow.modela_order_id}/pay/`, {
        method: "POST",
        headers: { Authorization: `Bearer ${auth.token}`, "Content-Type": "application/json", "Idempotency-Key": "dairiq-insurance-pay-" + applicationId },
        body: JSON.stringify({ accepted_total, accepted_quote_ref, fee_accepted, partner_fee_accepted, terms_accepted }),
      });

      const elapsed = Date.now() - startTime;
      const resText = await res.text();
      let resData: Record<string, unknown> = {};
      try { resData = JSON.parse(resText); } catch { resData = { raw: resText }; }

      await logRequest(admin, `POST /insurance/orders/${appRow.modela_order_id}/pay/`, "POST", applicationId, appRow.modela_order_id, res.status, res.ok ? null : resText.slice(0, 300), 0, res.ok ? "COMPLETED" : "FAILED", elapsed);

      if (!res.ok) {
        if (res.status < 500 && res.status !== 409) {
          await admin.from("insurance_applications").update({
            status: "QUOTATION_AVAILABLE",
            modela_status: appRow.modela_status || "quotation_available",
            payment_initiated_at: null,
            quote_accepted_at: null,
          }).eq("id", applicationId).eq("status", "PAYMENT_INITIATED").is("payment_confirmed_at", null);
        }
        return json({ error: "Payment initiation failed", detail: resText.slice(0, 300) }, 502);
      }

      await admin.from("insurance_quotes").update({
        accepted_total: persistedTotal,
        fee_accepted: true,
        partner_fee_accepted: true,
        terms_accepted: true,
        accepted_quote_ref: persistedQuoteRef,
        accepted_at: paymentStartedAt,
      }).eq("id", quote.id);
      await admin.from("insurance_quotes").update({ status: "ACCEPTED" })
        .eq("id", quote.id).eq("status", "AVAILABLE");

      await admin.from("insurance_applications").update({
        modela_status: "payment_initiated",
      }).eq("id", applicationId).eq("status", "PAYMENT_INITIATED");

      await admin.rpc("record_insurance_event", {
        p_application_id: applicationId,
        p_event_type: "payment_initiated",
        p_event_description: "Modela sandbox payment initiation accepted; synthetic lifecycle automation started",
        p_modela_status: "payment_initiated",
        p_event_data: resData,
      });

      // Respond immediately while the verified synthetic lifecycle continues
      // in the Edge Function background task. This is sandbox-only; live
      // production payment/settlement/issuance remains provider-event driven.
      if (auth.sandbox) {
        EdgeRuntime.waitUntil(
          advanceSyntheticSandboxLifecycle(admin, auth, applicationId, appRow.modela_order_id)
            .catch((error) => console.error("[modela-proxy] Automatic synthetic lifecycle stopped:", {
              applicationId, orderId: appRow.modela_order_id, error: (error as Error).message,
            })),
        );
      }

      return json({ ...resData, sandbox: true, synthetic: true, cover_in_force: false, lifecycle_automation_started: auth.sandbox });
    }

    if (action === "advance") {
      // The admin client performs the provider call, so first prove that the
      // authenticated caller can read this application under its normal RLS.
      const { data: visibleApplication, error: visibilityError } = await userClient
        .from("insurance_applications")
        .select("id")
        .eq("id", applicationId)
        .maybeSingle();
      if (visibilityError || !visibleApplication) return json({ error: "Application not found or access denied" }, 404);

      const auth = await getModelaToken(admin);
      if (!auth || auth.mock || !auth.sandbox) return json({ error: "Advance is available only with configured Modela sandbox credentials" }, 400);
      const { data: appRow } = await admin.from("insurance_applications")
        .select("modela_order_id, status, modela_status")
        .eq("id", applicationId).maybeSingle();
      if (!appRow?.modela_order_id) return json({ error: "Application must be submitted first" }, 400);

      const nextState = String(body.next_state || "payment_received").toLowerCase();
      const happyPath: Record<string, string> = {
        payment_pending: "payment_received",
        payment_received: "settlement_pending",
        settlement_pending: "issuance_pending",
        issuance_pending: "issued",
        issued: "active",
      };
      const exceptions = ["information_required", "referred", "declined", "quote_expired", "payment_failed", "payment_uncertain", "cancelled", "refund_pending", "refunded"];
      if (!Object.values(happyPath).includes(nextState) && !exceptions.includes(nextState)) {
        return json({ error: "Unsupported sandbox state", allowed_states: [...Object.values(happyPath), ...exceptions] }, 400);
      }

      // Read the authoritative Modela state before advancing. This prevents skipped
      // lifecycle stages and makes retries safe if the previous POST already landed.
      const orderRes = await modelaFetch(auth, `${MODELA_BASE}/insurance/orders/${appRow.modela_order_id}/`, {
        headers: { Authorization: `Bearer ${auth.token}` },
      });
      const orderRaw = await orderRes.text();
      let order: Record<string, unknown> = {};
      try { order = JSON.parse(orderRaw); } catch { order = { raw: orderRaw }; }
      await logRequest(admin, `GET /orders/${appRow.modela_order_id}/ (advance preflight)`, "GET", applicationId, appRow.modela_order_id, orderRes.status, orderRes.ok ? null : orderRaw.slice(0, 500), 0, orderRes.ok ? "COMPLETED" : "FAILED", Date.now() - startTime);
      if (!orderRes.ok) return json({ error: "Could not verify current Modela sandbox order state", detail: order }, 502);

      const currentState = String(order.status || order.modela_status || "").toLowerCase();
      if (currentState !== nextState && happyPath[currentState] !== nextState) {
        return json({
          error: "Sandbox lifecycle transition is out of sequence",
          current_state: currentState,
          requested_state: nextState,
          next_expected_state: happyPath[currentState] || null,
          message: "Advance one Modela-confirmed state at a time; no payment or policy state has been changed.",
        }, 409);
      }
      if (currentState === nextState) {
        return json({ ...order, sandbox: true, synthetic: true, already_at_requested_state: true, cover_in_force: false });
      }

      const res = await modelaFetch(auth, `${MODELA_BASE}/insurance/orders/${appRow.modela_order_id}/advance/`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": "dairiq-insurance-advance-" + applicationId + "-" + nextState },
        body: JSON.stringify({ next_state: nextState }),
      });
      const raw = await res.text();
      let data: Record<string, unknown> = {};
      try { data = JSON.parse(raw); } catch { data = { raw }; }
      await logRequest(admin, `POST /orders/${appRow.modela_order_id}/advance`, "POST", applicationId, appRow.modela_order_id, res.status, res.ok ? null : raw.slice(0, 1000), 0, res.ok ? "COMPLETED" : "FAILED", Date.now() - startTime);
      if (!res.ok) return json({ error: "Sandbox state advance failed", detail: data }, 502);

      // Confirm the provider's resulting state with a fresh GET before persisting it.
      const verifyRes = await modelaFetch(auth, `${MODELA_BASE}/insurance/orders/${appRow.modela_order_id}/`, {
        headers: { Authorization: `Bearer ${auth.token}` },
      });
      const verifyRaw = await verifyRes.text();
      let verified: Record<string, unknown> = {};
      try { verified = JSON.parse(verifyRaw); } catch { verified = { raw: verifyRaw }; }
      await logRequest(admin, `GET /orders/${appRow.modela_order_id}/ (advance verification)`, "GET", applicationId, appRow.modela_order_id, verifyRes.status, verifyRes.ok ? null : verifyRaw.slice(0, 500), 0, verifyRes.ok ? "COMPLETED" : "FAILED", Date.now() - startTime);
      if (!verifyRes.ok || String(verified.status || "").toLowerCase() !== nextState) {
        return json({ error: "Modela accepted the sandbox advance but the resulting state could not be independently verified", accepted: true, requested_state: nextState, provider_response: data, verification: verified, cover_in_force: false }, 502);
      }

      const statusMap: Record<string, string> = {
        payment_received: "PAYMENT_CONFIRMED",
        settlement_pending: "SETTLEMENT_PENDING",
        issuance_pending: "POLICY_ISSUANCE_PENDING",
        issued: "POLICY_ISSUANCE_PENDING",
        active: "POLICY_ISSUANCE_PENDING",
        information_required: "ADDITIONAL_INFO_REQUIRED",
        referred: "REFERRED",
        declined: "REJECTED",
        quote_expired: "EXPIRED",
        payment_failed: "PAYMENT_FAILED",
        payment_uncertain: "PAYMENT_UNCERTAIN",
        cancelled: "CANCELLED",
        refund_pending: "REFUND_PENDING",
        refunded: "REFUNDED",
      };
      const update: Record<string, unknown> = {
        status: statusMap[nextState] || appRow.status,
        modela_status: nextState,
        modela_response: verified,
      };
      if (["payment_received", "settlement_pending", "issuance_pending", "issued", "active"].includes(nextState)) {
        update.payment_confirmed_at = new Date().toISOString();
      }
      // Synthetic sandbox orders never create policy records or cover dates.
      // Keep the provider response for audit, but do not persist policy-shaped fixtures.
      const { error: persistError } = await admin.from("insurance_applications").update(update).eq("id", applicationId);
      if (persistError) return json({ error: "Modela state was verified but DairiQ could not persist it", accepted: true, detail: persistError.message }, 500);

      await admin.rpc("record_insurance_event", {
        p_application_id: applicationId,
        p_event_type: nextState,
        p_event_description: "Modela sandbox state verified as " + nextState,
        p_modela_status: nextState,
        p_event_data: verified,
      });
      return json({ ...verified, sandbox: true, synthetic: true, verified: true, cover_in_force: false });
    }

    // --- Combined poll (status + events in one call) ---
    // This is the primary action for the frontend polling loop. It fetches
    // both the order and its events in parallel, syncs status to the DB,
    // records new events, and returns a normalized response.
    if (action === "poll" || action === "status") {
      const auth = await getModelaToken(admin);
      if (!auth) return json({ error: "Modela authentication failed" }, 502);

      const { data: appRow } = await admin.from("insurance_applications")
        .select("modela_order_id, quote_requested_at, unsigned_proposal_path, proposal_signed")
        .eq("id", applicationId).maybeSingle();
      if (!appRow?.modela_order_id) return json({ error: "Application has not been submitted" }, 400);
      if (!appRow.unsigned_proposal_path || !appRow.proposal_signed) {
        return json({ error: "Polling is available only after proposal generation and signed proposal upload." }, 409);
      }
      let quoteRequestedAt = appRow.quote_requested_at as string | null;
      if (!quoteRequestedAt) {
        // Recover only from a successful, logged POST for this exact application/order.
        const { data: acceptedRequest } = await admin.from("integration_log")
          .select("request_timestamp")
          .eq("application_id", applicationId)
          .eq("modela_order_id", appRow.modela_order_id)
          .eq("request_method", "POST")
          .gte("http_status", 200).lt("http_status", 300)
          .ilike("api_endpoint", "%request-quote%")
          .order("request_timestamp", { ascending: false }).limit(1).maybeSingle();
        quoteRequestedAt = acceptedRequest?.request_timestamp || null;
        if (quoteRequestedAt) {
          const { error: repairError } = await admin.from("insurance_applications")
            .update({ quote_requested_at: quoteRequestedAt, status: "UNDERWRITING", modela_status: "underwriting" })
            .eq("id", applicationId).is("quote_requested_at", null);
          if (repairError) return json({ error: "Could not reconcile the accepted quote request timestamp", detail: repairError.message }, 500);
        }
      }
      if (!quoteRequestedAt) {
        return json({ error: "No successful quote request is recorded. Submit the quote request once all required documents are confirmed." }, 409);
      }
      const { data: confirmedDocs } = await admin.from("insurance_documents")
        .select("document_type").eq("application_id", applicationId).eq("upload_status", "confirmed");
      const confirmedTypes = new Set((confirmedDocs || []).map((d) => d.document_type));
      const requiredTypes = ["identity", "kra_pin", "veterinary_health", "signed_proposal", "vaccination"];
      const missingTypes = requiredTypes.filter((type) => !confirmedTypes.has(type));
      if (missingTypes.length) return json({ error: "Polling is blocked until all required documents are confirmed.", missing_documents: missingTypes }, 409);

      if (auth.mock) {
        const mock = sandboxResponse("status", appRow.modela_order_id);
        return json(mock);
      }

      // Fetch order and events in parallel
      const [orderRes, eventsRes] = await Promise.all([
        modelaFetch(auth, `${MODELA_BASE}/insurance/orders/${appRow.modela_order_id}/`, {
          headers: { Authorization: `Bearer ${auth.token}` },
        }),
        modelaFetch(auth, `${MODELA_BASE}/insurance/orders/${appRow.modela_order_id}/events/`, {
          headers: { Authorization: `Bearer ${auth.token}` },
        }),
      ]);

      const elapsed = Date.now() - startTime;
      const orderText = await orderRes.text();
      let orderData: Record<string, unknown> = {};
      try { orderData = JSON.parse(orderText); } catch { orderData = { raw: orderText }; }

      const eventsText = await eventsRes.text();
      let eventsData: Record<string, unknown> = {};
      try { eventsData = JSON.parse(eventsText); } catch { eventsData = { raw: eventsText }; }

      await logRequest(admin, `GET /insurance/orders/${appRow.modela_order_id}/`, "GET", applicationId, appRow.modela_order_id, orderRes.status, orderRes.ok ? null : orderText.slice(0, 300), 0, orderRes.ok ? "COMPLETED" : "FAILED", elapsed);
      await logRequest(admin, `GET /insurance/orders/${appRow.modela_order_id}/events/`, "GET", applicationId, appRow.modela_order_id, eventsRes.status, eventsRes.ok ? null : eventsText.slice(0, 300), 0, eventsRes.ok ? "COMPLETED" : "FAILED", elapsed);

      if (!orderRes.ok) {
        return json({ error: "Status check failed", detail: orderText.slice(0, 300) }, 502);
      }

      // Sync the application status from the real Modela order response.
      // The DB function handles the carrier_request_status → UNDERWRITING
      // and insurer_premium → QUOTATION_AVAILABLE mapping.
      // Normalise both live and synthetic quote payload shapes. Modela may
      // return quote details at the order root or nested under quote/pricing.
      const quotePayload = (orderData.quote || {}) as Record<string, unknown>;
      const pricingPayload = (orderData.pricing || quotePayload.pricing || {}) as Record<string, unknown>;
      const quoteRef = orderData.quote_reference || orderData.carrier_quote_ref ||
        quotePayload.reference || quotePayload.quote_reference || quotePayload.quote_ref;
      const insurerPremium = orderData.insurer_premium ?? orderData.premium ??
        pricingPayload.insurer_premium ?? quotePayload.premium;
      if (quoteRef) orderData.carrier_quote_ref = String(quoteRef);
      if (insurerPremium != null) orderData.insurer_premium = insurerPremium;
      if (orderData.modela_fee == null) orderData.modela_fee = pricingPayload.modela_fee ?? pricingPayload.service_fee;
      if (orderData.partner_fee == null && pricingPayload.partner_fee != null) orderData.partner_fee = pricingPayload.partner_fee;
      if (orderData.fee_tax == null && pricingPayload.fee_tax != null) orderData.fee_tax = pricingPayload.fee_tax;
      if (orderData.total == null) orderData.total = pricingPayload.total ?? pricingPayload.total_payable;
      const modelaStatus = orderData.status as string || "unknown";
      await admin.rpc("sync_insurance_application_status", {
        p_application_id: applicationId,
        p_modela_status: modelaStatus,
        p_modela_order_data: orderData,
      });

      // Modela collects the premium. Only its order state confirms payment.
      const lifecycle: Record<string, string> = {
        payment_pending: "PAYMENT_INITIATED",
        payment_received: "PAYMENT_CONFIRMED",
        settlement_pending: "SETTLEMENT_PENDING",
        issuance_pending: "POLICY_ISSUANCE_PENDING",
        issued: "POLICY_ISSUED",
        active: "ACTIVE",
        information_required: "ADDITIONAL_INFO_REQUIRED",
        referred: "REFERRED",
        declined: "REJECTED",
        quote_expired: "EXPIRED",
        payment_failed: "PAYMENT_FAILED",
        payment_uncertain: "PAYMENT_UNCERTAIN",
        cancelled: "CANCELLED",
        refund_pending: "REFUND_PENDING",
        refunded: "REFUNDED",
      };
      const quotePricing = (orderData.pricing || {}) as Record<string, unknown>;
      const partnerFee = orderData.partner_fee ?? quotePricing.partner_fee;
      if (partnerFee != null) {
        const { data: latestQuote } = await admin.from("insurance_quotes").select("id").eq("application_id", applicationId).order("created_at", { ascending: false }).limit(1).maybeSingle();
        if (latestQuote?.id) await admin.from("insurance_quotes").update({ partner_fee: Number(partnerFee) }).eq("id", latestQuote.id);
      }
      const providerState = modelaStatus.toLowerCase();
      const mappedStatus = auth.sandbox
        ? (["issued", "active"].includes(providerState) ? "POLICY_ISSUANCE_PENDING" : lifecycle[providerState])
        : (providerState === "active"
          ? (orderData.cover_in_force === true ? "ACTIVE" : "POLICY_ISSUANCE_PENDING")
          : lifecycle[providerState]);
      if (mappedStatus) {
        const update: Record<string, unknown> = { status: mappedStatus, modela_status: providerState, modela_response: orderData };
        if (providerState === "payment_received") update.payment_confirmed_at = new Date().toISOString();
        if (!auth.sandbox && ["issued", "active"].includes(providerState)) {
          const issuedAt = orderData.issued_at || orderData.policy_issued_at;
          const policyNumber = orderData.policy_reference || orderData.policy_number;
          if (issuedAt) update.policy_issued_at = issuedAt;
          if (policyNumber) update.policy_number = policyNumber;
          if (orderData.policy_start_date || orderData.cover_start) update.policy_start_date = orderData.policy_start_date || orderData.cover_start;
          if (orderData.policy_end_date || orderData.cover_end) update.policy_end_date = orderData.policy_end_date || orderData.cover_end;
          if (orderData.policy_document_url) update.policy_document_url = orderData.policy_document_url;
        }
        await admin.from("insurance_applications").update(update).eq("id", applicationId);
      }

      // Persist events idempotently — Modela returns a flat array of
      // {id, kind, data, created_at} objects.
      const events = Array.isArray(eventsData) ? eventsData : (Array.isArray((eventsData as Record<string, unknown>).events) ? (eventsData as Record<string, unknown>).events : []);
      const eventKindLabels: Record<string, string> = {
        submitted: "Application submitted",
        document_received: "Document received",
        carrier_request_queued: "Insurer quote request queued",
        carrier_request_sent: "Insurer quote request sent",
        carrier_quote_received: "Insurer quote received",
        carrier_quote_declined: "Insurer declined to quote",
        additional_info_required: "Additional information required",
        payment_initiated: "Payment initiated",
        payment_received: "Payment confirmed by Modela",
        payment_confirmed: "Payment confirmed by Modela",
        settlement_pending: "Payment received; settlement pending",
        issuance_pending: "Policy issuance pending",
        issued: "Policy issued",
        active: "Insurance cover active",
        payment_failed: "Payment failed",
        payment_uncertain: "Payment status uncertain",
        refund_pending: "Refund pending",
        refunded: "Refund completed",
        policy_issued: "Policy issued",
      };
      for (const evt of events as Record<string, unknown>[]) {
        const kind = String(evt.kind || "unknown");
        const evtId = evt.id != null ? String(evt.id) : null;
        await admin.rpc("record_insurance_event", {
          p_application_id: applicationId,
          p_event_type: kind,
          p_event_description: eventKindLabels[kind] || kind.replace(/_/g, " "),
          p_modela_event_id: evtId,
          p_modela_status: null,
          p_event_data: evt,
          p_occurred_at: evt.created_at || new Date().toISOString(),
        });
      }

      // Read back the synced application status and quote
      const { data: syncedApp } = await admin.from("insurance_applications")
        .select("status, modela_status")
        .eq("id", applicationId).maybeSingle();
      const { data: syncedQuote } = await admin.from("insurance_quotes")
        .select("*").eq("application_id", applicationId)
        .order("created_at", { ascending: false }).limit(1).maybeSingle();

      // Determine if a quote is available
      const syncedPremium = orderData.insurer_premium as number | null;
      const syncedQuoteRef = orderData.carrier_quote_ref as string | null;
      const quoteAvailable = syncedPremium != null && !!syncedQuoteRef && syncedQuoteRef !== "";

      return json({
        sandbox: auth.sandbox,
        synthetic: auth.sandbox,
        cover_in_force: orderData.cover_in_force === true,
        order: orderData,
        events: events,
        application_status: syncedApp?.status || "SUBMITTED",
        modela_status: modelaStatus,
        carrier_request_status: orderData.carrier_request_status || null,
        status_message: orderData.status_message || null,
        quote_available: quoteAvailable,
        quote: syncedQuote || null,
        poll_interval_ms: ["payment_pending", "payment_received", "settlement_pending", "issuance_pending", "issued", "payment_uncertain", "refund_pending"].includes(modelaStatus.toLowerCase())
          ? 30000
          : (quoteAvailable ? 0 : (["queued", "simulated_quoted"].includes(String(orderData.carrier_request_status || "").toLowerCase()) ? 15000 : 30000)),
      });
    }

    // --- Events only (standalone) ---
    if (action === "events") {
      const auth = await getModelaToken(admin);
      if (!auth) return json({ error: "Modela authentication failed" }, 502);

      const { data: appRow } = await admin.from("insurance_applications").select("modela_order_id").eq("id", applicationId).maybeSingle();
      if (!appRow?.modela_order_id) return json({ error: "Application has not been submitted" }, 400);

      if (auth.mock) {
        const mock = sandboxResponse("events");
        return json(mock);
      }

      const res = await modelaFetch(auth, `${MODELA_BASE}/insurance/orders/${appRow.modela_order_id}/events/`, {
        headers: { Authorization: `Bearer ${auth.token}` },
      });

      const elapsed = Date.now() - startTime;
      const resText = await res.text();
      let resData: Record<string, unknown> = {};
      try { resData = JSON.parse(resText); } catch { resData = { raw: resText }; }

      await logRequest(admin, `GET /insurance/orders/${appRow.modela_order_id}/events/`, "GET", applicationId, appRow.modela_order_id, res.status, res.ok ? null : resText.slice(0, 300), 0, res.ok ? "COMPLETED" : "FAILED", elapsed);

      if (!res.ok) {
        return json({ error: "Events fetch failed", detail: resText.slice(0, 300) }, 502);
      }

      const events = Array.isArray(resData) ? resData : (Array.isArray((resData as Record<string, unknown>).events) ? (resData as Record<string, unknown>).events : []);
      const eventKindLabels: Record<string, string> = {
        submitted: "Application submitted",
        document_received: "Document received",
        carrier_request_queued: "Insurer quote request queued",
        carrier_request_sent: "Insurer quote request sent",
        carrier_quote_received: "Insurer quote received",
        carrier_quote_declined: "Insurer declined to quote",
        additional_info_required: "Additional information required",
        payment_initiated: "Payment initiated",
        payment_confirmed: "Payment confirmed",
        policy_issued: "Policy issued",
      };
      for (const evt of events as Record<string, unknown>[]) {
        const kind = String(evt.kind || "unknown");
        const evtId = evt.id != null ? String(evt.id) : null;
        await admin.rpc("record_insurance_event", {
          p_application_id: applicationId,
          p_event_type: kind,
          p_event_description: eventKindLabels[kind] || kind.replace(/_/g, " "),
          p_modela_event_id: evtId,
          p_modela_status: null,
          p_event_data: evt,
          p_occurred_at: evt.created_at || new Date().toISOString(),
        });
      }

      return json({ events, sandbox: auth.sandbox, synthetic: auth.sandbox, cover_in_force: false });
    }

    return json({ error: `Unknown action: ${action}`, debug: { rawPath, segments, bodyKeys: Object.keys(body) } }, 404);
  } catch (err) {
    console.error("[modela-proxy] Error:", (err as Error).message);
    return json({ error: "Internal error", detail: (err as Error).message }, 500);
  }
});