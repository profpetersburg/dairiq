import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// Normalise a phone number to E.164 (+2547XXXXXXXX). Kenyan numbers arrive in three
// shapes depending on where the user typed them — 0712345678, 712345678 or
// +254712345678 — and all three must reach Twilio as +254712345678. The local prefix
// has to be replaced with the country code, never simply stripped: "+" + "712345678"
// is not a dialable number and Twilio rejects it.
function normalizePhone(raw: string): string {
  let phone = String(raw).replace(/\s/g, "").replace(/[-()]/g, "");
  if (phone.startsWith("+")) return phone;
  if (phone.startsWith("254")) return "+" + phone;
  if (phone.startsWith("0")) return "+254" + phone.slice(1);
  if (phone.length === 9) return "+254" + phone;
  if (phone.length >= 10) return "+" + phone;
  return phone;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const { phone_number, message, reference } = await req.json();

    if (!phone_number || !message) {
      return new Response(
        JSON.stringify({ error: "Missing required fields: phone_number, message" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const accountSid = Deno.env.get("TWILIO_ACCOUNT_SID");
    const authToken = Deno.env.get("TWILIO_AUTH_TOKEN");
    const twilioFrom = Deno.env.get("TWILIO_PHONE_NUMBER");

    const normalizedPhone = normalizePhone(phone_number);

    if (!accountSid || !authToken || !twilioFrom) {
      console.log("[send-sms] Twilio not configured — skipping SMS to", normalizedPhone);
      return new Response(
        JSON.stringify({ success: false, sent: false, to: normalizedPhone, reason: "SMS provider not configured" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    console.log(`[send-sms] Sending SMS ref=${reference || 'none'} to ${normalizedPhone}`);

    // Twilio REST API — works globally in 180+ countries
    const twilioUrl = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;

    const formData = new URLSearchParams();
    formData.append("From", twilioFrom);
    formData.append("To", normalizedPhone);
    formData.append("Body", String(message).slice(0, 1600));

    const authHeader = "Basic " + btoa(`${accountSid}:${authToken}`);

    const smsResponse = await fetch(twilioUrl, {
      method: "POST",
      headers: {
        "Authorization": authHeader,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formData.toString(),
    });

    if (!smsResponse.ok) {
      const errText = await smsResponse.text();
      console.error("[send-sms] Twilio API error:", smsResponse.status, errText);
      return new Response(
        JSON.stringify({ success: false, sent: false, to: normalizedPhone, reason: "SMS API returned error", error: errText.slice(0, 300) }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const smsData = await smsResponse.json();
    console.log("[send-sms] SMS sent successfully to", normalizedPhone, "sid:", smsData.sid);

    return new Response(
      JSON.stringify({ success: true, sent: true, to: normalizedPhone, provider_ref: smsData.sid }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    console.error("[send-sms] Error:", err.message);
    return new Response(
      JSON.stringify({ success: false, sent: false, reason: "Internal error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
