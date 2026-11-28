import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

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

function emailHtml(subject: string, body: string): string {
  return `
    <div style="font-family: -apple-system, Segoe UI, Roboto, sans-serif; max-width: 560px; margin: 0 auto;">
      <div style="background: #0d4a36; color: #ffffff; padding: 20px; border-radius: 8px 8px 0 0;">
        <h1 style="margin: 0; font-size: 20px; font-weight: 700;">DairiQ</h1>
      </div>
      <div style="padding: 24px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 8px 8px;">
        <h2 style="margin: 0 0 12px; font-size: 17px; color: #111827;">${escapeHtml(subject)}</h2>
        <p style="margin: 0; color: #374151; line-height: 1.6; font-size: 14px;">${escapeHtml(body)}</p>
        <p style="margin: 24px 0 0; color: #9ca3af; font-size: 12px;">
          Sent by DairiQ. Open the app to manage your subscription.
        </p>
      </div>
    </div>
  `;
}

type NotificationRow = {
  id: string;
  channel: "IN_APP" | "EMAIL" | "SMS";
  subject: string;
  body: string;
  user_id: string | null;
  org_id: string;
};

async function sendEmail(
  supabase: ReturnType<typeof serviceClient>,
  row: NotificationRow,
): Promise<{ ok: boolean; ref?: string; error?: string }> {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  if (!apiKey) return { ok: false, error: "Email provider not configured" };

  if (!row.user_id) return { ok: false, error: "No user_id for email recipient" };

  const { data: user } = await supabase.auth.admin.getUserById(row.user_id);
  if (!user?.user?.email) return { ok: false, error: "No email address on file" };

  const subject = row.subject || "DairiQ notification";
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: "DairiQ <noreply@dairiq.com>",
      to: [user.user.email],
      subject,
      html: emailHtml(subject, row.body),
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    console.error("[subscription-notifications] Resend error", response.status, text);
    return { ok: false, error: "Email provider rejected the message" };
  }

  const data = await response.json();
  return { ok: true, ref: data.id };
}

async function sendSms(
  supabase: ReturnType<typeof serviceClient>,
  row: NotificationRow,
): Promise<{ ok: boolean; ref?: string; error?: string }> {
  const accountSid = Deno.env.get("TWILIO_ACCOUNT_SID");
  const authToken = Deno.env.get("TWILIO_AUTH_TOKEN");
  const from = Deno.env.get("TWILIO_PHONE_NUMBER");

  if (!accountSid || !authToken || !from) {
    return { ok: false, error: "SMS provider not configured" };
  }

  if (!row.user_id) return { ok: false, error: "No user_id for SMS recipient" };

  const { data: settings } = await supabase
    .from("user_2fa_settings")
    .select("two_factor_phone")
    .eq("user_id", row.user_id)
    .maybeSingle();

  const phone = settings?.two_factor_phone;
  if (!phone) return { ok: false, error: "No phone number on file" };

  const normalized = phone.replace(/\s/g, "").replace(/[-()]/g, "");
  const to = normalized.startsWith("+") ? normalized
    : normalized.startsWith("0") ? "+254" + normalized.slice(1)
    : "+" + normalized;

  const form = new URLSearchParams();
  form.append("From", from);
  form.append("To", to);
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
    const text = await response.text();
    console.error("[subscription-notifications] Twilio error", response.status, text);
    return { ok: false, error: "SMS provider rejected the message" };
  }

  const data = await response.json();
  return { ok: true, ref: data.sid };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) {
    return new Response(JSON.stringify({ error: "Not authorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  if (token !== Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) {
    return new Response(JSON.stringify({ error: "Not authorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const supabase = serviceClient();

    // Claim pending notifications
    const { data: rows, error: claimError } = await supabase
      .from("subscription_notifications")
      .select("id, channel, subject, body, user_id, org_id")
      .eq("status", "PENDING")
      .or(`scheduled_for.is.null,scheduled_for.lte.${new Date().toISOString()}`)
      .order("created_at", { ascending: true })
      .limit(50);

    if (claimError) {
      console.error("[subscription-notifications] claim failed", claimError.message);
      return new Response(JSON.stringify({ error: "Could not claim the queue" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const notifications = (rows ?? []) as NotificationRow[];
    let sent = 0;
    let skipped = 0;
    let failed = 0;

    for (const row of notifications) {
      let result: { ok: boolean; ref?: string; error?: string };

      if (row.channel === "IN_APP") {
        // IN_APP notifications are delivered via the app's notification query —
        // they just need to be marked as SENT so they don't pile up.
        result = { ok: true };
      } else if (row.channel === "EMAIL") {
        result = await sendEmail(supabase, row);
      } else if (row.channel === "SMS") {
        result = await sendSms(supabase, row);
      } else {
        result = { ok: false, error: "Unknown channel" };
      }

      const updateData: Record<string, unknown> = {
        status: result.ok ? "SENT" : (/not configured/.test(result.error ?? "") ? "SKIPPED" : "FAILED"),
        attempts: 1,
        sent_at: result.ok ? new Date().toISOString() : null,
      };
      if (!result.ok) updateData.last_error = result.error;

      await supabase
        .from("subscription_notifications")
        .update(updateData)
        .eq("id", row.id);

      if (result.ok) sent++;
      else if (/not configured/.test(result.error ?? "")) skipped++;
      else failed++;
    }

    return new Response(
      JSON.stringify({ claimed: notifications.length, sent, skipped, failed }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    console.error("[subscription-notifications] unexpected error", (err as Error).message);
    return new Response(JSON.stringify({ error: "Internal error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
