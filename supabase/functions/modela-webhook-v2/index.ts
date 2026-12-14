import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, x-modela-event-id, x-modela-key-id, x-modela-signature", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
function toHex(bytes: ArrayBuffer): string { return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
function constantTimeEqual(a: string, b: string): boolean { if (a.length !== b.length) return false; let diff = 0; for (let i=0;i<a.length;i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i); return diff === 0; }
async function verify(secret: string, timestamp: string, raw: string, signature: string): Promise<boolean> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return constantTimeEqual(toHex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(timestamp + "." + raw))), signature);
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const started = Date.now();
  try {
    const eventId = req.headers.get("X-Modela-Event-ID") || "";
    const keyId = req.headers.get("X-Modela-Key-ID") || "";
    const signatureHeader = req.headers.get("X-Modela-Signature") || "";
    const secret = Deno.env.get("MODELA_WEBHOOK_SECRET") || "";
    const expectedKeyId = Deno.env.get("MODELA_WEBHOOK_KEY_ID") || "";
    if (secret.length < 32 || !expectedKeyId) return json({ error: "Production Modela webhook signing credentials are not provisioned." }, 503);
    if (!eventId || !keyId || keyId !== expectedKeyId || !signatureHeader) return json({ error: "Missing or unrecognised Modela signature headers." }, 401);
    const match = /^t=(\d+),v1=([a-f0-9]{64})$/i.exec(signatureHeader);
    if (!match || Math.abs(Math.floor(Date.now()/1000) - Number(match[1])) > 300) return json({ error: "Invalid or expired Modela signature." }, 401);
    const raw = await req.text();
    if (!(await verify(secret, match[1], raw, match[2].toLowerCase()))) return json({ error: "Invalid Modela signature." }, 401);
    const payload = JSON.parse(raw) as Record<string, unknown>;
    const orderId = String(payload.order_id || "");
    const type = String(payload.type || "");
    if (!orderId || !type.startsWith("insurance.") || String(payload.id || "") !== eventId) return json({ error: "Invalid Modela event reference." }, 400);

    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: app, error: lookupError } = await db.from("insurance_applications").select("id").eq("modela_order_id", orderId).maybeSingle();
    if (lookupError) throw lookupError;
    if (!app) return json({ error: "Order not found for this DairiQ partner." }, 404);
    const { data: existing, error: duplicateError } = await db.from("insurance_events").select("id").eq("modela_event_id", eventId).maybeSingle();
    if (duplicateError) throw duplicateError;
    if (existing) return json({ received: true, duplicate: true, event_id: eventId });

    const createdAt = payload.created_at ? new Date(String(payload.created_at)).toISOString() : new Date().toISOString();
    const state = type.slice("insurance.".length);
    const lifecycle: Record<string,{status:string;modela:string}> = {
      issued: {status:"POLICY_ISSUED",modela:"issued"},
      active: {status:"ACTIVE",modela:"active"},
      expired: {status:"EXPIRED",modela:"expired"},
    };
    const { error: insertError } = await db.from("insurance_events").insert({
      application_id: app.id, modela_event_id: eventId, event_type: type,
      event_description: state.startsWith("service_case_")
        ? "Modela servicing case milestone received. Policy status remains unchanged."
        : "Verified Modela policy lifecycle event received.",
      modela_status: lifecycle[state]?.modela || (typeof payload.status === "string" ? payload.status : null),
      event_data: { id:eventId, order_id:orderId, status:payload.status ?? null, type, created_at:createdAt, key_id:keyId },
      occurred_at: createdAt,
    });
    if (insertError && !String(insertError.code || "").startsWith("23")) throw insertError;
    if (lifecycle[state]) {
      const { error } = await db.from("insurance_applications").update({
        status: lifecycle[state].status, modela_status: lifecycle[state].modela, updated_at: new Date().toISOString(),
      }).eq("id", app.id);
      if (error) throw error;
    }
    await db.rpc("log_integration_request", {
      p_api_endpoint:"POST /functions/v1/modela-webhook-v2", p_request_method:"POST",
      p_application_id:app.id, p_modela_order_id:orderId, p_http_status:200,
      p_error_details:null, p_retry_count:0, p_processing_status:"COMPLETED", p_response_time_ms:Date.now()-started,
    });
    return json({ received:true, event_id:eventId });
  } catch (error) {
    console.error("[modela-webhook-v2]", (error as Error).message);
    return json({ error:"Webhook processing failed." },500);
  }
});
