import { createClient } from "npm:@supabase/supabase-js@2.58.0";
import { collectionProviderBlock } from "../_shared/payment-provider-controls.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const MODELA_BASE = Deno.env.get("MODELA_API_BASE_URL") || "https://www.modelainsurance.com/api/v1";

// ---------------------------------------------------------------------------
// Token management: Modela uses bearer-token auth. The token is fetched on
// demand and cached in the database (module-level state is NOT shared across
// invocations). The cache row is a singleton keyed by a boolean PK.
// ---------------------------------------------------------------------------
async function getModelaToken(supabase: ReturnType<typeof createClient>): Promise<{ token: string; sandbox: boolean; error?: string } | null> {
  const username = Deno.env.get("MODELA_USERNAME");
  const password = Deno.env.get("MODELA_PASSWORD");

  if (!username || !password) {
    return { token: "", sandbox: true };
  }

  // Check cache first
  const { data: cached } = await supabase
    .from("modela_token_cache")
    .select("token, expires_at")
    .eq("id", true)
    .maybeSingle();

  if (cached && cached.token && new Date(cached.expires_at) > new Date(Date.now() + 60000)) {
    return { token: cached.token, sandbox: false };
  }

  let res: Response;
  try {
    res = await fetch(`${MODELA_BASE}/auth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
  } catch (e) {
    return { token: "", sandbox: false, error: `Network error contacting Modela: ${(e as Error).message}` };
  }

  if (!res.ok) {
    const errText = await res.text();
    console.error("[modela-proxy] Auth failed:", res.status, errText);
    return { token: "", sandbox: false, error: `Modela auth HTTP ${res.status}: ${errText.slice(0, 300)}` };
  }

  const data = await res.json();
  const token = data.access || data.access_token || data.token;
  if (!token) {
    console.error("[modela-proxy] No token in auth response. Keys: " + Object.keys(data).join(", "));
    return { token: "", sandbox: false, error: `No token field in auth response. Response keys: ${Object.keys(data).join(", ")}. Full response: ${JSON.stringify(data).slice(0, 300)}` };
  }

  // Token TTL is ~10 minutes; cache for 8 minutes to refresh before expiry
  const expiresAt = new Date(Date.now() + 8 * 60 * 1000).toISOString();
  try {
    await supabase.from("modela_token_cache").upsert({
      id: true,
      token,
      expires_at: expiresAt,
    });
  } catch (e) {
    console.error("[modela-proxy] Token cache write failed:", (e as Error).message);
  }

  return { token, sandbox: false };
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

// ---------------------------------------------------------------------------
// Partner UUID resolution: Modela's identity endpoint returns a partners
// array. We find the DairiQ partner and extract its UUID for use in order
// submission. The display name must never be sent as the partner identifier.
// ---------------------------------------------------------------------------
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function resolvePartnerUuid(token: string): Promise<string> {
  const res = await fetch(`${MODELA_BASE}/insurance/orders/identity`, {
    headers: { Authorization: `Bearer ${token}` },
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
        debug: { rawPath, action, credentialsConfigured: !!(Deno.env.get("MODELA_USERNAME") && Deno.env.get("MODELA_PASSWORD")) },
      };

      try {
        const auth = await getModelaToken(admin);

        if (!auth) {
          report.authentication.detail = "Authentication failed — check MODELA_USERNAME and MODELA_PASSWORD";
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

        if (auth.sandbox) {
          report.authentication = { success: false, detail: "Sandbox mode — MODELA_USERNAME/MODELA_PASSWORD not configured" };
          report.identity = { success: false, detail: "Skipped (sandbox)" };
          report.products = { success: false, detail: "Skipped (sandbox)" };
          report.sandbox = true;
          report.total_ms = Date.now() - startTimeTotal;
          return json(report);
        }

        report.authentication = { success: true, detail: "Authenticated successfully" };

        // Step 2: Identity
        try {
          const idStart = Date.now();
          const idRes = await fetch(`${MODELA_BASE}/insurance/orders/identity`, {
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
          const prodRes = await fetch(`${MODELA_BASE}/insurance/orders/products`, {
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
              for (const p of products) {
                const prod = p as Record<string, unknown>;
                await admin.from("insurance_products").upsert({
                  modela_product_id: String(prod.code || prod.id || prod.product_id),
                  name: String(prod.insurer ? `${prod.insurer} Livestock Insurance` : prod.name || "Insurance product"),
                  description: `Pricing: ${prod.pricing || "insurer_quote_required"}. Fee rate: ${prod.modela_fee_rate || "5%"}. Documents: ${Array.isArray(prod.document_kinds) ? prod.document_kinds.join(", ") : "—"}`,
                  cover_options: Array.isArray(prod.requirements) ? prod.requirements.filter((r: Record<string, unknown>) => String(r.path || "").startsWith("cover.")) : [],
                  required_fields: Array.isArray(prod.requirements) ? prod.requirements : [],
                  required_documents: Array.isArray(prod.document_kinds) ? prod.document_kinds.map((d: string) => ({ type: d, label: d, required: true })) : [],
                  is_active: true,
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
      if (!auth) return json({ error: "Modela authentication failed" }, 502);

      if (auth.sandbox) {
        const mock = sandboxResponse("products");
        return json(mock);
      }

      const res = await fetch(`${MODELA_BASE}/insurance/orders/products`, {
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
      for (const p of products) {
        const prod = p as Record<string, unknown>;
        await admin.from("insurance_products").upsert({
          modela_product_id: String(prod.code || prod.id || prod.product_id),
          name: String(prod.insurer ? `${prod.insurer} Livestock Insurance` : prod.name || "Insurance product"),
          description: `Pricing: ${prod.pricing || "insurer_quote_required"}. Fee rate: ${prod.modela_fee_rate || "5%"}. Documents: ${Array.isArray(prod.document_kinds) ? prod.document_kinds.join(", ") : "—"}`,
          cover_options: Array.isArray(prod.requirements) ? prod.requirements.filter((r: Record<string, unknown>) => String(r.path || "").startsWith("cover.")) : [],
          required_fields: Array.isArray(prod.requirements) ? prod.requirements : [],
          required_documents: Array.isArray(prod.document_kinds) ? prod.document_kinds.map((d: string) => ({ type: d, label: d, required: true })) : [],
          is_active: true,
          raw: prod,
          cached_at: new Date().toISOString(),
        }, { onConflict: "modela_product_id" });
      }

      return json({ products, sandbox: false });
    }

    // --- Identity verification (admin connection test) ---
    if (action === "identity") {
      const auth = await getModelaToken(admin);
      if (!auth) return json({ error: "Modela authentication failed", connected: false }, 502);
      if (auth.sandbox) return json({ ...sandboxResponse("identity"), connected: false, sandbox: true });

      const res = await fetch(`${MODELA_BASE}/insurance/orders/identity`, {
        headers: { Authorization: `Bearer ${auth.token}` },
      });
      const elapsed = Date.now() - startTime;
      await logRequest(admin, "GET /insurance/orders/identity", "GET", null, null, res.status, null, 0, res.ok ? "COMPLETED" : "FAILED", elapsed);

      if (!res.ok) {
        const errText = await res.text();
        return json({ error: "Identity check failed", detail: errText.slice(0, 300), connected: false }, 502);
      }

      const data = await res.json();
      return json({ ...data, connected: true, sandbox: false });
    }

    // --- All other actions require an application_id ---
    const applicationId = body.application_id || segments[1] || null;
    if (!applicationId && ["submit", "upload", "request-quote", "pay", "status", "events"].includes(action)) {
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

      if (auth.sandbox) {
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
        partnerUuid = await resolvePartnerUuid(auth.token);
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

      const payload = {
        partner: partnerUuid,
        product: appRow.modela_product_id,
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

      const res = await fetch(`${MODELA_BASE}/insurance/orders/`, {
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

      return json({ ...resData, sandbox: false });
    }

    // --- Upload document ---
    if (action === "upload") {
      const auth = await getModelaToken(admin);
      if (!auth) return json({ error: "Modela authentication failed" }, 502);

      const { document_id } = body;
      if (!document_id) return json({ error: "document_id is required" }, 400);

      const { data: appRow } = await admin.from("insurance_applications").select("modela_order_id").eq("id", applicationId).maybeSingle();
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

      if (auth.sandbox) {
        const mock = sandboxResponse("upload");
        await admin.from("insurance_documents").update({
          modela_document_id: "mock-doc-" + Date.now(),
          uploaded_to_modela_at: new Date().toISOString(),
          upload_status: "confirmed",
          rejection_reason: null,
        }).eq("id", document_id);
        return json(mock);
      }

      // Upload to Modela as multipart form data. The "kind" field tells
      // Modela which kind of document this is — confirmed by testing against
      // the live API (the product schema uses "document_kinds" but the
      // multipart upload field is singular "kind"). The Idempotency-Key
      // header is required by Modela for document uploads — it deduplicates
      // retries. Content-Type is intentionally omitted so fetch sets the
      // multipart boundary automatically.
      console.log("[modela-proxy] Upload kind:", docType, "file_name:", docRow.file_name, "order_id:", appRow.modela_order_id);
      const formData = new FormData();
      formData.append("file", new Blob([fileData], { type: "application/pdf" }), docRow.file_name);
      formData.append("kind", docType);

      const res = await fetch(`${MODELA_BASE}/insurance/orders/${appRow.modela_order_id}/documents/`, {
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

      return json({ ...resData, sandbox: false, document_type: docType });
    }

    // --- Request quote ---
    if (action === "request-quote") {
      const { data: appRow } = await admin.from("insurance_applications")
        .select("modela_order_id, quote_idempotency_key, status, payment_initiated_at, payment_confirmed_at")
        .eq("id", applicationId)
        .maybeSingle();
      if (!appRow?.modela_order_id) return json({ error: "Application must be submitted first" }, 400);
      if (appRow.payment_confirmed_at || appRow.payment_initiated_at) {
        return json({ error: "Payment has already been initiated or confirmed for this application. A new quote cannot be requested." }, 409);
      }

      // Prevent duplicate requests: if a quote request is already pending or
      // has been submitted to Modela, reject the duplicate call. The client
      // must wait for the existing request to complete or fail before retrying.
      if (appRow.status === "QUOTE_PENDING" || appRow.status === "UNDERWRITING") {
        return json({ error: "A quote request is already in progress. Wait for it to complete before requesting again.", status: appRow.status }, 409);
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
      if (missingDocs.length > 0) {
        return json({
          error: "All five mandatory documents must be uploaded and confirmed before requesting a quote.",
          missing_documents: missingDocs,
        }, 400);
      }

      // Do not request Modela credentials for expired, paid or otherwise ineligible applications.
      const auth = await getModelaToken(admin);
      if (!auth) return json({ error: "Modela authentication failed" }, 502);

      // Atomically claim the quote request before making the external request.
      const quoteRequestStartedAt = new Date().toISOString();
      const { data: quoteClaim, error: quoteClaimError } = await admin.from("insurance_applications")
        .update({ status: "QUOTE_PENDING", quote_requested_at: quoteRequestStartedAt })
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

      if (auth.sandbox) {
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

      const res = await fetch(`${MODELA_BASE}/insurance/orders/${appRow.modela_order_id}/request-quote/`, {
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
        }).eq("id", applicationId).eq("status", "QUOTE_PENDING").is("payment_initiated_at", null).is("payment_confirmed_at", null);
        const missingDocs = resData.missing_documents as string[] | undefined;
        return json({ error: "Quote request failed", detail: resText.slice(0, 1000), status: res.status, field_errors: resData, missing_documents: missingDocs }, 502);
      }

      // Determine the application lifecycle state from Modela's actual response.
      // Do NOT assume HTTP 200 means the insurer has completed underwriting.
      const modelaStatus = String(resData.status || resData.quote_status || "").toLowerCase();
      let newStatus = "UNDERWRITING";
      let eventDescription = "Quote request submitted to insurer, underwriting in progress";
      let eventType = "quote_requested";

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

      await admin.from("insurance_applications").update({
        status: newStatus,
        modela_status: modelaStatus || newStatus.toLowerCase(),
      }).eq("id", applicationId).eq("status", "QUOTE_PENDING")
        .is("payment_initiated_at", null).is("payment_confirmed_at", null);

      await admin.rpc("record_insurance_event", {
        p_application_id: applicationId,
        p_event_type: eventType,
        p_event_description: eventDescription,
        p_modela_status: modelaStatus || newStatus.toLowerCase(),
        p_event_data: resData,
      });

      return json({ ...resData, sandbox: false, application_status: newStatus });
    }

    // --- Pay (accept the persisted Modela quote; live provider owns collection) ---
    if (action === "pay") {
      const { accepted_total, fee_accepted, partner_fee_accepted, terms_accepted, accepted_quote_ref } = body;
      if (fee_accepted !== true || partner_fee_accepted !== true || terms_accepted !== true ||
          accepted_total == null || !accepted_quote_ref) {
        return json({
          error: "Explicit acceptance is required for the Modela fee, DairiQ partner fee, terms and exact quoted total",
        }, 400);
      }

      const { data: appRow, error: appError } = await admin
        .from("insurance_applications")
        .select("modela_order_id,status,modela_status,payment_initiated_at,payment_confirmed_at")
        .eq("id", applicationId)
        .maybeSingle();
      if (appError || !appRow?.modela_order_id) {
        return json({ error: "Application must be submitted first" }, 400);
      }
      if (appRow.payment_confirmed_at || appRow.payment_initiated_at ||
          ["PAYMENT_CONFIRMED", "SETTLEMENT_PENDING", "POLICY_ISSUANCE_PENDING", "POLICY_ISSUED", "ACTIVE", "EXPIRED", "CANCELLED"].includes(String(appRow.status))) {
        return json({ error: "Payment has already been initiated or confirmed, or this application is no longer payable." }, 409);
      }
      if (appRow.status !== "QUOTATION_AVAILABLE") {
        return json({ error: "The application is not awaiting quote acceptance.", status: appRow.status }, 409);
      }

      const { data: quote, error: quoteError } = await admin
        .from("insurance_quotes")
        .select("id,modela_quote_ref,quote_reference,status,total_payable,premium,modela_fee,partner_fee")
        .eq("application_id", applicationId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (quoteError || !quote || quote.status !== "AVAILABLE") {
        return json({ error: "No available persisted Modela quote was found for acceptance" }, 409);
      }

      const persistedQuoteRef = String(quote.modela_quote_ref || quote.quote_reference || "");
      const acceptedTotal = Number(accepted_total);
      const persistedTotal = Number(quote.total_payable);
      if (!persistedQuoteRef || persistedQuoteRef !== String(accepted_quote_ref) ||
          !Number.isFinite(acceptedTotal) || !Number.isFinite(persistedTotal) ||
          Math.round(acceptedTotal * 100) !== Math.round(persistedTotal * 100)) {
        return json({
          error: "Accepted quote reference or total does not match the latest available Modela quote",
          expected_quote_ref: persistedQuoteRef || null,
          expected_total: Number.isFinite(persistedTotal) ? persistedTotal : null,
        }, 409);
      }

      const providerBlock = await collectionProviderBlock(admin, "mpesa");
      if (providerBlock) return json(providerBlock.body, providerBlock.status);

      // Do not request Modela credentials until the application and quote are eligible.
      const auth = await getModelaToken(admin);
      if (!auth) return json({ error: "Modela authentication failed" }, 502);
      if (auth.sandbox) return json({ error: "Live payment is unavailable while production Modela credentials are not configured" }, 503);

      // Atomically reserve the one allowed payment attempt before contacting Modela.
      const paymentStartedAt = new Date().toISOString();
      const { data: paymentClaim, error: paymentClaimError } = await admin.from("insurance_applications")
        .update({
          status: "PAYMENT_INITIATED",
          modela_status: "payment_initiation_pending",
          payment_initiated_at: paymentStartedAt,
          quote_accepted_at: paymentStartedAt,
        })
        .eq("id", applicationId)
        .eq("status", "QUOTATION_AVAILABLE")
        .is("payment_initiated_at", null)
        .is("payment_confirmed_at", null)
        .select("id")
        .maybeSingle();
      if (paymentClaimError) return json({ error: "Could not reserve the payment attempt safely." }, 500);
      if (!paymentClaim) return json({ error: "A payment attempt has already started or the quote is no longer payable." }, 409);

      const idempotencyKey = "dairiq-insurance-pay-" + applicationId;
      const res = await fetch(`${MODELA_BASE}/insurance/orders/${appRow.modela_order_id}/pay/`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${auth.token}`,
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          accepted_total: persistedTotal,
          accepted_quote_ref: persistedQuoteRef,
          fee_accepted: true,
          partner_fee_accepted: true,
          terms_accepted: true,
        }),
      });

      const elapsed = Date.now() - startTime;
      const resText = await res.text();
      let resData: Record<string, unknown> = {};
      try { resData = JSON.parse(resText); } catch { resData = { raw: resText }; }
      await logRequest(
        admin,
        `POST /insurance/orders/${appRow.modela_order_id}/pay/`,
        "POST",
        applicationId,
        appRow.modela_order_id,
        res.status,
        res.ok ? null : resText.slice(0, 1000),
        0,
        res.ok ? "COMPLETED" : "FAILED",
        elapsed,
      );

      if (!res.ok) {
        // Release the claim only for a definitive client rejection. A conflict,
        // timeout or server error is ambiguous and must not trigger another pay.
        if (res.status < 500 && res.status !== 409) {
          await admin.from("insurance_applications").update({
            status: "QUOTATION_AVAILABLE",
            modela_status: appRow.modela_status || "quotation_available",
            payment_initiated_at: null,
            quote_accepted_at: null,
          }).eq("id", applicationId).eq("status", "PAYMENT_INITIATED").is("payment_confirmed_at", null);
        }
        return json({ error: "Payment initiation failed", detail: resText.slice(0, 1000), status: res.status }, 502);
      }

      const { error: quoteMetadataError } = await admin.from("insurance_quotes").update({
        accepted_total: persistedTotal,
        fee_accepted: true,
        partner_fee_accepted: true,
        terms_accepted: true,
        accepted_quote_ref: persistedQuoteRef,
        accepted_at: paymentStartedAt,
      }).eq("id", quote.id);
      if (quoteMetadataError) {
        console.error("[modela-proxy] Payment accepted by Modela but quote acceptance persistence failed:", quoteMetadataError.message);
        return json({ error: "Modela accepted payment initiation but DairiQ could not persist quote acceptance", accepted: true }, 500);
      }

      // A fast payment webhook may already have moved the quote to PAID.
      const { error: quoteStatusError } = await admin.from("insurance_quotes").update({
        status: "ACCEPTED",
      }).eq("id", quote.id).eq("status", "AVAILABLE");
      if (quoteStatusError) {
        console.error("[modela-proxy] Could not mark quote accepted:", quoteStatusError.message);
        return json({ error: "Payment was accepted by Modela but quote state could not be updated", accepted: true }, 500);
      }

      await admin.from("insurance_applications").update({
        modela_status: String(resData.status || "payment_pending").toLowerCase(),
      }).eq("id", applicationId).eq("status", "PAYMENT_INITIATED");

      await admin.rpc("record_insurance_event", {
        p_application_id: applicationId,
        p_event_type: "payment_initiated",
        p_event_description: "Payment initiation accepted by Modela; awaiting provider-confirmed payment and issuance events",
        p_modela_status: String(resData.status || "payment_pending").toLowerCase(),
        p_event_data: resData,
      });

      return json({ ...resData, sandbox: false, synthetic: false, lifecycle_automation_started: false });
    }

    // --- Combined poll (status + events in one call) ---
    // This is the primary action for the frontend polling loop. It fetches
    // both the order and its events in parallel, syncs status to the DB,
    // records new events, and returns a normalized response.
    if (action === "poll" || action === "status") {
      const auth = await getModelaToken(admin);
      if (!auth) return json({ error: "Modela authentication failed" }, 502);

      const { data: appRow } = await admin.from("insurance_applications").select("modela_order_id").eq("id", applicationId).maybeSingle();
      if (!appRow?.modela_order_id) return json({ error: "Application has not been submitted" }, 400);

      if (auth.sandbox) {
        const mock = sandboxResponse("status", appRow.modela_order_id);
        return json(mock);
      }

      // Fetch order and events in parallel
      const [orderRes, eventsRes] = await Promise.all([
        fetch(`${MODELA_BASE}/insurance/orders/${appRow.modela_order_id}/`, {
          headers: { Authorization: `Bearer ${auth.token}` },
        }),
        fetch(`${MODELA_BASE}/insurance/orders/${appRow.modela_order_id}/events/`, {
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
      const modelaStatus = orderData.status as string || "unknown";
      await admin.rpc("sync_insurance_application_status", {
        p_application_id: applicationId,
        p_modela_status: modelaStatus,
        p_modela_order_data: orderData,
      });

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

      // Read back the synced application status and quote
      const { data: syncedApp } = await admin.from("insurance_applications")
        .select("status, modela_status")
        .eq("id", applicationId).maybeSingle();
      const { data: syncedQuote } = await admin.from("insurance_quotes")
        .select("*").eq("application_id", applicationId)
        .order("created_at", { ascending: false }).limit(1).maybeSingle();

      // Determine if a quote is available
      const insurerPremium = orderData.insurer_premium as number | null;
      const carrierQuoteRef = orderData.carrier_quote_ref as string | null;
      const quoteAvailable = insurerPremium != null && !!carrierQuoteRef && carrierQuoteRef !== "";

      return json({
        sandbox: false,
        order: orderData,
        events: events,
        application_status: syncedApp?.status || "SUBMITTED",
        modela_status: modelaStatus,
        carrier_request_status: orderData.carrier_request_status || null,
        status_message: orderData.status_message || null,
        quote_available: quoteAvailable,
        quote: syncedQuote || null,
        poll_interval_ms: quoteAvailable ? 0 : (["SUBMITTED", "UNDERWRITING"].includes(syncedApp?.status || "SUBMITTED") ? 43200000 : 300000),
      });
    }

    // --- Events only (standalone) ---
    if (action === "events") {
      const auth = await getModelaToken(admin);
      if (!auth) return json({ error: "Modela authentication failed" }, 502);

      const { data: appRow } = await admin.from("insurance_applications").select("modela_order_id").eq("id", applicationId).maybeSingle();
      if (!appRow?.modela_order_id) return json({ error: "Application has not been submitted" }, 400);

      if (auth.sandbox) {
        const mock = sandboxResponse("events");
        return json(mock);
      }

      const res = await fetch(`${MODELA_BASE}/insurance/orders/${appRow.modela_order_id}/events/`, {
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

      return json({ events, sandbox: false });
    }

    return json({ error: `Unknown action: ${action}`, debug: { rawPath, segments, bodyKeys: Object.keys(body) } }, 404);
  } catch (err) {
    console.error("[modela-proxy] Error:", (err as Error).message);
    return json({ error: "Internal error", detail: (err as Error).message }, 500);
  }
});
