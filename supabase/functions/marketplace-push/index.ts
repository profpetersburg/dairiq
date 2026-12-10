import { createClient } from "npm:@supabase/supabase-js@2.58.0";
import webpush from "npm:web-push@3.6.7";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!supabaseUrl || !serviceRoleKey) throw new Error("Supabase service credentials are unavailable");
const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const { data: config, error: configError } = await admin.rpc("get_marketplace_push_config");
    if (configError || !config?.internalToken || !config?.publicKey || !config?.privateKey || !config?.subject) {
      console.error("[marketplace-push] VAPID configuration unavailable", configError?.message);
      return json({ error: "Push delivery is not configured" }, 503);
    }
    const suppliedToken = req.headers.get("x-dairiq-internal-token") ?? "";
    if (suppliedToken.length !== config.internalToken.length || suppliedToken !== config.internalToken) {
      return json({ error: "Not authorized" }, 401);
    }

    const event = await req.json();
    const recipientUserId = typeof event.recipientUserId === "string" ? event.recipientUserId : "";
    const title = typeof event.title === "string" ? event.title.slice(0, 100) : "DairiQ";
    const body = typeof event.body === "string" ? event.body.slice(0, 240) : "You have a new update.";
    const url = typeof event.url === "string" && event.url.startsWith("/") && !event.url.startsWith("//") ? event.url : "/";
    const kind = typeof event.kind === "string" ? event.kind : "general";
    const tag = typeof event.tag === "string" ? event.tag.slice(0, 120) : undefined;
    if (!recipientUserId) return json({ error: "Missing recipient" }, 400);

    webpush.setVapidDetails(config.subject, config.publicKey, config.privateKey);
    const { data: subscriptions, error: subscriptionError } = await admin
      .from("push_subscriptions").select("id, endpoint, p256dh_key, auth_secret").eq("user_id", recipientUserId);
    if (subscriptionError) {
      console.error("[marketplace-push] subscription lookup failed", subscriptionError.message);
      return json({ error: "Could not load subscriptions" }, 500);
    }

    let sent = 0, expired = 0, failed = 0;
    const payload = JSON.stringify({ title, body, url, kind, tag, requireInteraction: event.requireInteraction === true });
    for (const row of subscriptions ?? []) {
      try {
        await webpush.sendNotification({ endpoint: row.endpoint, keys: { p256dh: row.p256dh_key, auth: row.auth_secret } }, payload, { TTL: 43200 });
        sent += 1;
      } catch (error) {
        const statusCode = Number(error?.statusCode ?? 0);
        if (statusCode === 404 || statusCode === 410) {
          await admin.from("push_subscriptions").delete().eq("id", row.id);
          expired += 1;
        } else {
          failed += 1;
          console.error("[marketplace-push] delivery failed", statusCode || "unknown");
        }
      }
    }
    return json({ sent, expired, failed, subscriptions: subscriptions?.length ?? 0 });
  } catch (error) {
    console.error("[marketplace-push] unexpected error", error instanceof Error ? error.message : "unknown");
    return json({ error: "Push delivery failed" }, 500);
  }
});
