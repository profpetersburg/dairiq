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
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return json({ error: "Authentication required" }, 401);

    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) return json({ error: "Invoice service is not configured" }, 503);

    const userClient = createClient(url, anonKey, {
      global: { headers: { Authorization: authorization } },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return json({ error: "Invalid or expired session" }, 401);

    const body = await req.json();
    const farmId = body?.farmId;
    const billingAccountId = body?.billingAccountId;
    const consultationId = body?.consultationId || null;
    const description = typeof body?.description === "string" ? body.description.trim().slice(0, 500) : "";
    const dueAt = body?.dueAt ? new Date(body.dueAt) : null;
    const items = body?.items;

    if (typeof farmId !== "string" || typeof billingAccountId !== "string") {
      return json({ error: "Select a farm and billing account" }, 400);
    }
    if (consultationId !== null && typeof consultationId !== "string") {
      return json({ error: "Invalid consultation selection" }, 400);
    }
    if (dueAt && Number.isNaN(dueAt.getTime())) return json({ error: "Invalid invoice due date" }, 400);
    if (!Array.isArray(items) || items.length < 1 || items.length > 30) {
      return json({ error: "Add between 1 and 30 invoice items" }, 400);
    }

    const cleanItems = [];
    for (const item of items) {
      const lineDescription = typeof item?.description === "string" ? item.description.trim() : "";
      const quantity = Number(item?.quantity);
      const unitPrice = Number(item?.unit_price);
      if (!lineDescription || lineDescription.length > 240 ||
          !Number.isFinite(quantity) || quantity <= 0 || quantity > 100000 ||
          !Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 100000000) {
        return json({ error: "Check each invoice description, quantity and unit price" }, 400);
      }
      cleanItems.push({
        description: lineDescription,
        quantity: String(quantity),
        unit_price: String(unitPrice),
      });
    }

    const admin = createClient(url, serviceKey);
    const { data: invoiceId, error } = await admin.rpc("create_vet_invoice", {
      p_veterinarian_user_id: user.id,
      p_farm_id: farmId,
      p_billing_account_id: billingAccountId,
      p_consultation_id: consultationId,
      p_description: description || null,
      p_due_at: dueAt ? dueAt.toISOString() : null,
      p_items: cleanItems,
    });
    if (error) {
      console.error("[vet-create-invoice] Invoice issuance failed:", error.message);
      const status = error.code === "42501" ? 403 : error.code === "23505" ? 409 : 400;
      return json({ error: error.message || "Could not issue invoice" }, status);
    }
    return json({ success: true, invoiceId });
  } catch (error) {
    console.error("[vet-create-invoice] Unexpected error:", error);
    return json({ error: "Unable to issue invoice. Please try again." }, 500);
  }
});
