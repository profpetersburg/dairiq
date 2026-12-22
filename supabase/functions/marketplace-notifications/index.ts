import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// The outbox is an internal queue, so this worker is not a public endpoint: it
// authenticates with the service-role key that Supabase injects into every function.
function serviceClient() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// Matches the normalization used by send-sms so a number stored locally still reaches Twilio.
function normalizePhone(raw: string): string {
  const phone = String(raw).replace(/\s/g, "").replace(/[-()]/g, "");
  if (phone.startsWith("+")) return phone;
  if (phone.startsWith("0")) return "+254" + phone.slice(1);
  if (phone.length >= 10) return "+" + phone;
  return phone;
}

function emailHtml(subject: string, body: string, link?: string): string {
  return `
    <div style="font-family: -apple-system, Segoe UI, Roboto, sans-serif; max-width: 560px; margin: 0 auto;">
      <div style="background: #0d4a36; color: #ffffff; padding: 20px; border-radius: 8px 8px 0 0;">
        <h1 style="margin: 0; font-size: 20px; font-weight: 700;">DairiQ</h1>
      </div>
      <div style="padding: 24px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 8px 8px;">
        <h2 style="margin: 0 0 12px; font-size: 17px; color: #111827;">${escapeHtml(subject)}</h2>
        <p style="margin: 0; color: #374151; line-height: 1.6; font-size: 14px;">${escapeHtml(body)}</p>
        ${link ? `<p style="margin: 20px 0;"><a href="${escapeHtml(link)}" style="color: #0d4a36; font-weight: 600;">View order details</a></p>` : ""}
        <p style="margin: 24px 0 0; color: #9ca3af; font-size: 12px;">
          Sent by DairiQ. Open the app to see the full details.
        </p>
      </div>
    </div>
  `;
}

type OutboxRow = {
  id: string;
  channel: "SMS" | "EMAIL";
  recipient_address: string | null;
  subject: string | null;
  body: string;
  event_type: string;
  order_id: string | null;
  attempts?: number;
};

async function sendSms(row: OutboxRow): Promise<{ ok: boolean; ref?: string; error?: string; stop?: boolean }> {
  if (["DELIVERY_BUYER_CODE", "COLLECTION_BUYER_CODE"].includes(row.event_type) && (row.attempts ?? 1) > 1) {
    return { ok: false, error: "Confirmation code SMS previously attempted; check delivery before resending", stop: true };
  }
  const accountSid = Deno.env.get("TWILIO_ACCOUNT_SID");
  const authToken = Deno.env.get("TWILIO_AUTH_TOKEN");
  const from = Deno.env.get("TWILIO_PHONE_NUMBER");

  if (!accountSid || !authToken || !from) {
    return { ok: false, error: "SMS provider not configured" };
  }

  const form = new URLSearchParams();
  form.append("From", from);
  form.append("To", normalizePhone(row.recipient_address!));
  form.append("Body", row.body.slice(0, 1600));

  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization: "Basic " + btoa(`${accountSid}:${authToken}`),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
    },
  );

  if (!response.ok) {
    // A provider error may include message content; never log a delivery code.
    console.error("[marketplace-notifications] Twilio error", response.status);
    return { ok: false, error: "SMS provider rejected the message" };
  }

  const data = await response.json();
  return { ok: true, ref: data.sid };
}

function refundOrderLink(row: OutboxRow): string | undefined {
  if (!row.order_id || (!/^MARKETPLACE_(REFUND_|WALLET_CREDITED)/.test(row.event_type) && !["DELIVERY_BUYER_CODE", "COLLECTION_BUYER_CODE"].includes(row.event_type))) return undefined;
  const staging = Deno.env.get("SUPABASE_URL")?.includes("qggzkwovufvxcqyuxzla");
  // Use the canonical environment-specific origin; notification links must not
  // depend on an optional deployment setting or point to an arbitrary host.
  const base = staging ? "https://profpetersburg-dairi-f71x.bolt.host" : "https://dairiq.com";
  const path = row.event_type === "MARKETPLACE_REFUND_REQUESTED"
    ? `/app/supplier/orders/${encodeURIComponent(row.order_id)}`
    : `/app/marketplace/orders/${encodeURIComponent(row.order_id)}#${row.event_type === "DELIVERY_BUYER_CODE" ? "delivery-confirmation-code" : row.event_type === "COLLECTION_BUYER_CODE" ? "collection-confirmation-code" : "refund-decision"}`;
  return new URL(path, base).toString();
}

async function sendEmail(row: OutboxRow): Promise<{ ok: boolean; ref?: string; error?: string }> {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  if (!apiKey) return { ok: false, error: "Email provider not configured" };

  const subject = row.subject || "DairiQ notification";
  const link = refundOrderLink(row);

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Idempotency-Key": `marketplace-notification/${row.id}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: "DairiQ <noreply@dairiq.com>",
      to: [row.recipient_address],
      subject,
      html: emailHtml(subject, row.body, link),
      text: link ? `${row.body}\n\nView order: ${link}` : row.body,
    }),
  });

  if (!response.ok) {
    console.error("[marketplace-notifications] Resend error", response.status);
    return { ok: false, error: "Email provider rejected the message" };
  }

  const data = await response.json();
  return { ok: true, ref: data.id };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  // The scheduler calls this without a user session, so JWT verification is off.
  // The bearer token must therefore be proven, otherwise an anonymous caller could
  // drain the queue and send messages on our behalf. Accept the service-role key,
  // or the scheduler's own token whose SHA-256 digest is held in Vault — the raw
  // value never leaves the database.
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) {
    return new Response(JSON.stringify({ error: "Not authorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  if (token !== Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    const tokenHash = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");

    const { data: expected } = await serviceClient()
      .from("marketplace_notification_worker_token")
      .select("token_hash")
      .maybeSingle();

    if (!expected || expected.token_hash !== tokenHash) {
      return new Response(JSON.stringify({ error: "Not authorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
  }

  try {
    const supabase = serviceClient();

    const { data: claimed, error: claimError } = await supabase.rpc(
      "claim_marketplace_notifications",
      { p_limit: 50 },
    );

    if (claimError) {
      console.error("[marketplace-notifications] claim failed", claimError.message);
      return new Response(JSON.stringify({ error: "Could not claim the queue", detail: claimError.message, code: claimError.code }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const rows = (claimed ?? []) as OutboxRow[];
    let sent = 0;
    let skipped = 0;
    let failed = 0;

    for (const queuedRow of rows) {
      let row = queuedRow;
      if (["DELIVERY_BUYER_CODE", "COLLECTION_BUYER_CODE"].includes(row.event_type)) {
        const resolver = row.event_type === "COLLECTION_BUYER_CODE" ? "resolve_collection_code_notification" : "resolve_delivery_code_notification";
        const { data: body, error } = await supabase.rpc(resolver, { p_notification_id: row.id });
        if (error || typeof body !== "string" || !body) {
          await supabase.rpc("complete_marketplace_notification", {
            p_id: row.id, p_status: error ? "FAILED" : "SKIPPED",
            p_error: error ? "Could not resolve confirmation notification" : "Confirmation code no longer active or channel disabled",
          });
          if (error) failed += 1; else skipped += 1;
          continue;
        }
        // Never persist or log the buyer's code in the general notification outbox.
        row = { ...row, body };
      }
      if (!row.recipient_address) {
        await supabase.rpc("complete_marketplace_notification", {
          p_id: row.id,
          p_status: "SKIPPED",
          p_error: "No address on file",
        });
        skipped += 1;
        continue;
      }

      let result: { ok: boolean; ref?: string; error?: string; stop?: boolean };
      try {
        result = row.channel === "SMS" ? await sendSms(row) : await sendEmail(row);
      } catch {
        result = { ok: false, error: "Notification provider unavailable" };
      }

      if (result.ok) {
        await supabase.rpc("complete_marketplace_notification", {
          p_id: row.id,
          p_status: "SENT",
          p_provider_ref: result.ref ?? null,
        });
        sent += 1;
      } else {
        // A missing provider is a configuration state, not a delivery failure: mark it
        // skipped so it does not consume the retry budget, and keep the row for the log.
        const isConfig = result.stop || /not configured/.test(result.error ?? "");
        await supabase.rpc("complete_marketplace_notification", {
          p_id: row.id,
          p_status: isConfig ? "SKIPPED" : "FAILED",
          p_error: result.error ?? "Unknown error",
        });
        if (isConfig) skipped += 1;
        else failed += 1;
      }
    }

    return new Response(
      JSON.stringify({ claimed: rows.length, sent, skipped, failed }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch {
    // Avoid exposing provider exception contents or buyer codes in worker logs.
    console.error("[marketplace-notifications] unexpected error");
    return new Response(JSON.stringify({ error: "Internal error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
