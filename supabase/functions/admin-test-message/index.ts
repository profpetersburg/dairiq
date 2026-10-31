import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// Kenyan numbers arrive as 0712345678, 712345678 or +254712345678 depending on where the
// user typed them. All three must leave as +254712345678 — the local prefix is replaced
// with the country code, never simply stripped. Kept identical to send-sms so a test
// result predicts what a real message will do.
function normalizePhone(raw: string): string {
  const phone = String(raw).replace(/\s/g, "").replace(/[-()]/g, "");
  if (phone.startsWith("+")) return phone;
  if (phone.startsWith("254")) return "+" + phone;
  if (phone.startsWith("0")) return "+254" + phone.slice(1);
  if (phone.length === 9) return "+254" + phone;
  if (phone.length >= 10) return "+" + phone;
  return phone;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

type Outcome = {
  status: "SENT" | "FAILED" | "SKIPPED";
  provider: string | null;
  providerRef: string | null;
  error: string | null;
  to: string;
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return json({ error: "Authentication required" }, 401);
    }

    const token = authHeader.replace("Bearer ", "");

    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: `Bearer ${token}` } } },
    );

    const { data: { user }, error: authErr } = await userClient.auth.getUser();
    if (authErr || !user) {
      return json({ error: "Invalid session" }, 401);
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Only platform admins may spend the send budget or read the test log. This is the
    // gate that keeps the tool on the admin side of the app; there is no client-side
    // check to bypass.
    const { data: platformUser } = await admin
      .from("platform_users")
      .select("id")
      .eq("user_id", user.id)
      .maybeSingle();

    if (!platformUser) {
      return json({ error: "Platform admin access required" }, 403);
    }

    const { channel, recipient, message } = await req.json();

    if (!channel || !recipient || !message) {
      return json({ error: "Missing required fields: channel, recipient, message" }, 400);
    }

    if (channel !== "SMS" && channel !== "EMAIL") {
      return json({ error: "channel must be SMS or EMAIL" }, 400);
    }

    const body = String(message).slice(0, 1600);
    const to = channel === "SMS" ? normalizePhone(String(recipient).trim()) : String(recipient).trim();

    if (channel === "SMS" && !/^\+[1-9]\d{6,14}$/.test(to)) {
      return json({ error: `"${to}" is not a usable phone number. Use a format like 0712345678.` }, 400);
    }

    if (channel === "EMAIL" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      return json({ error: `"${to}" is not a usable email address.` }, 400);
    }

    let subject: string | null = null;
    let outcome: Outcome;

    if (channel === "SMS") {
      const accountSid = Deno.env.get("TWILIO_ACCOUNT_SID");
      const authToken = Deno.env.get("TWILIO_AUTH_TOKEN");
      const twilioFrom = Deno.env.get("TWILIO_PHONE_NUMBER");

      if (!accountSid || !authToken || !twilioFrom) {
        outcome = {
          status: "SKIPPED",
          provider: "twilio",
          providerRef: null,
          error: "Twilio is not configured on this project",
          to,
        };
      } else {
        const formData = new URLSearchParams();
        formData.append("From", twilioFrom);
        formData.append("To", to);
        formData.append("Body", body);

        const res = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
          {
            method: "POST",
            headers: {
              Authorization: "Basic " + btoa(`${accountSid}:${authToken}`),
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body: formData.toString(),
          },
        );

        if (!res.ok) {
          const errText = await res.text();
          console.error("[admin-test-message] Twilio error:", res.status, errText);
          // Twilio returns a JSON body with a human-readable `message`; surface that
          // rather than the raw blob so the admin knows what to fix.
          let detail = errText.slice(0, 300);
          try {
            const parsed = JSON.parse(errText);
            if (parsed?.message) detail = String(parsed.message).slice(0, 300);
          } catch {
            // not JSON — keep the raw text
          }
          outcome = { status: "FAILED", provider: "twilio", providerRef: null, error: detail, to };
        } else {
          const data = await res.json();
          outcome = {
            status: "SENT",
            provider: "twilio",
            providerRef: data?.sid ? String(data.sid) : null,
            error: null,
            to,
          };
        }
      }
    } else {
      subject = "Dairiq test message";

      let fromEmail = "noreply@dairiq.com";
      const { data: settings } = await admin
        .from("site_settings")
        .select("from_email")
        .eq("id", 1)
        .maybeSingle();
      if (settings?.from_email) fromEmail = settings.from_email;

      const resendApiKey = Deno.env.get("RESEND_API_KEY");

      if (!resendApiKey) {
        outcome = {
          status: "SKIPPED",
          provider: "resend",
          providerRef: null,
          error: "Resend is not configured on this project",
          to,
        };
      } else {
        const html = `
          <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto;">
            <div style="background: #0d4a36; color: white; padding: 20px; text-align: center; border-radius: 8px 8px 0 0;">
              <h1 style="margin: 0; font-size: 22px;">Dairiq test message</h1>
              <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.85;">Sent from the platform admin console</p>
            </div>
            <div style="padding: 24px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 8px 8px;">
              <p style="color: #4b5563; line-height: 1.6; font-size: 14px;">${escapeHtml(body)}</p>
              <p style="color: #9ca3af; font-size: 12px; margin-top: 24px;">
                This is a test. It was requested by a platform administrator and no customer data is involved.
              </p>
            </div>
          </div>
        `;

        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: `Dairiq <${fromEmail}>`,
            to: [to],
            subject,
            html,
          }),
        });

        if (!res.ok) {
          const errText = await res.text();
          console.error("[admin-test-message] Resend error:", res.status, errText);
          let detail = errText.slice(0, 300);
          try {
            const parsed = JSON.parse(errText);
            if (parsed?.message) detail = String(parsed.message).slice(0, 300);
          } catch {
            // not JSON — keep the raw text
          }
          outcome = { status: "FAILED", provider: "resend", providerRef: null, error: detail, to };
        } else {
          const data = await res.json();
          outcome = {
            status: "SENT",
            provider: "resend",
            providerRef: data?.id ? String(data.id) : null,
            error: null,
            to,
          };
        }
      }
    }

    // Record the attempt whether it succeeded or not: a failed test is the useful one.
    const { error: logErr } = await admin.from("admin_message_tests").insert({
      admin_user_id: user.id,
      channel,
      recipient_address: outcome.to,
      body,
      subject,
      provider: outcome.provider,
      provider_ref: outcome.providerRef,
      status: outcome.status,
      error: outcome.error,
    });

    if (logErr) {
      console.error("[admin-test-message] Failed to write test log:", logErr.message);
    }

    return json({
      status: outcome.status,
      provider: outcome.provider,
      provider_ref: outcome.providerRef,
      error: outcome.error,
      to: outcome.to,
    });
  } catch (err) {
    console.error("[admin-test-message] Error:", (err as Error).message);
    return json({ error: "Internal error" }, 500);
  }
});
