import { sendProviderSms } from "../_shared/sms-provider.ts";

const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers });

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceKey || req.headers.get("Authorization") !== `Bearer ${serviceKey}`) {
    return json({ error: "Not authorized" }, 401);
  }

  const body = await req.json().catch(() => null);
  if (typeof body?.phone_number !== "string" || typeof body?.message !== "string") {
    return json({ error: "Missing required fields: phone_number, message" }, 400);
  }

  const result = await sendProviderSms(body.phone_number, body.message, (key) => Deno.env.get(key), undefined,
    body.reference === "2fa" ? "otp" : "transactional");
  return result.ok
    ? json({ success: true, sent: true, to: result.to, provider_ref: result.ref })
    : json({ success: false, sent: false, to: result.to, reason: result.error });
});
