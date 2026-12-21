type Env = (name: string) => string | undefined;
export type SmsResult =
  | { ok: true; provider: string; ref: string; to: string }
  | { ok: false; provider: string; error: string; to: string; stop?: boolean };

export function normalizeSmsPhone(raw: string): string {
  const phone = raw.trim().replace(/[\s()-]/g, "");
  if (/^0[17]\d{8}$/.test(phone)) return "+254" + phone.slice(1);
  if (/^[17]\d{8}$/.test(phone)) return "+254" + phone;
  if (/^\+[1-9]\d{6,14}$/.test(phone)) return phone;
  return /^[1-9]\d{9,14}$/.test(phone) ? "+" + phone : "";
}

export function queuedCelcomBlock(env: Env, createdAt: string | undefined, attempts = 0) {
  if (env("SMS_PROVIDER")?.trim().toLowerCase() !== "celcom") return undefined;
  const start = Date.parse(env("CELCOM_SMS_NOT_BEFORE") ?? "");
  if (!Number.isFinite(start)) return "Celcom queue start not configured";
  if (!(Date.parse(createdAt ?? "") >= start)) return "SMS predates Celcom cutover";
  if (attempts > 0) return "SMS previously attempted; check delivery before resending";
}

function celcomResponse(payload: unknown): { code: number; ref: string } | null {
  if (!payload || typeof payload !== "object" || !("responses" in payload)) return null;
  const rows = payload.responses;
  if (!Array.isArray(rows) || rows.length !== 1 || !rows[0] || typeof rows[0] !== "object") return null;
  const row = rows[0];
  const code = Number(row["respose-code"] ?? row["response-code"]);
  if (!Number.isInteger(code) || code < 100 || code > 9999) return null;
  const ref = typeof row.messageid === "number" || typeof row.messageid === "string" ? String(row.messageid) : "";
  return { code, ref: /^\d{1,40}$/.test(ref) ? ref : "" };
}

export async function sendProviderSms(
  raw: string,
  message: string,
  env: Env,
  request: typeof fetch = fetch,
  purpose: "transactional" | "otp" = "transactional",
): Promise<SmsResult> {
  const provider = env("SMS_PROVIDER")?.trim().toLowerCase() || "twilio";
  const to = normalizeSmsPhone(raw);
  const fail = (error: string, stop = false): SmsResult => ({ ok: false, provider, to, error, stop });
  if (!to) return fail("Invalid SMS recipient", true);
  if (!message.trim()) return fail("SMS message is empty", true);
  if (provider === "celcom") {
    const apiKey = env("CELCOM_API_KEY")?.trim();
    const partnerId = env("CELCOM_PARTNER_ID")?.trim();
    const sender = env("CELCOM_SENDER_ID")?.trim();
    if (!apiKey || !partnerId || !sender) return fail("SMS provider not configured", true);
    if (!/^\+254[17]\d{8}$/.test(to)) return fail("Celcom pilot requires a Kenyan mobile number", true);
    const project = env("SUPABASE_URL")?.replace(/\/$/, "");
    const staging = project === "https://qggzkwovufvxcqyuxzla.supabase.co";
    const production = project === "https://jnfnoaiacssshqjvzuag.supabase.co";
    if (!staging && !production) return fail("Celcom is not configured for this project", true);
    if (staging) {
      const allowed = (env("CELCOM_STAGING_ALLOWED_NUMBERS") ?? "").split(",").map(normalizeSmsPhone);
      if (!allowed.includes(to)) return fail("SMS recipient is not on the staging allowlist", true);
    }

    try {
      const endpoint = purpose === "otp" ? "sendotp" : "sendsms";
      const response = await request(`https://isms.celcomafrica.com/api/services/${endpoint}/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(8000),
        redirect: "error",
        body: JSON.stringify({
          partnerID: partnerId, apikey: apiKey, mobile: to.slice(1),
          message: message.slice(0, 1600), shortcode: sender, pass_type: "plain",
        }),
      });
      if (!response.ok) return fail(`Celcom HTTP ${response.status}; check delivery before resending`, true);
      const result = celcomResponse(await response.json());
      if (!result) return fail("Celcom response could not confirm acceptance; check delivery before resending", true);
      if (result.code !== 200) return fail(`Celcom rejected SMS (code ${result.code})`, true);
      if (!result.ref) return fail("Celcom accepted SMS without a reference; check delivery before resending", true);
      return { ok: true, provider, ref: result.ref, to };
    } catch {
      return fail("Celcom request outcome unknown; check delivery before resending", true);
    }
  }

  if (provider !== "twilio") return fail("SMS provider not configured", true);
  const sid = env("TWILIO_ACCOUNT_SID");
  const token = env("TWILIO_AUTH_TOKEN");
  const from = env("TWILIO_PHONE_NUMBER");
  if (!sid || !token || !from) return fail("SMS provider not configured");
  try {
    const response = await request(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: { Authorization: "Basic " + btoa(`${sid}:${token}`), "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ From: from, To: to, Body: message.slice(0, 1600) }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return fail(`SMS provider rejected the message (HTTP ${response.status})`);
    const data = await response.json();
    if (typeof data.sid !== "string" || !data.sid) return fail("SMS provider response missing a reference");
    return { ok: true, provider, ref: data.sid, to };
  } catch {
    return fail("SMS provider unavailable");
  }
}
