import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// Normalise phone number to E.164 international format (+<country_code><number>)
function normalizePhone(raw: string): string {
  let phone = String(raw).replace(/\s/g, "").replace(/[-()]/g, "");
  // Already has country code with +
  if (phone.startsWith("+")) return phone;
  // Strip leading 0 and add + (common for local numbers — best effort)
  if (phone.startsWith("0")) return "+" + phone.slice(1);
  // Starts with a country code directly (no leading 0 or +)
  if (phone.length >= 10 && !phone.startsWith("+")) return "+" + phone;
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

    if (!accountSid || !authToken || !twilioFrom) {
      console.log("[send-sms] Twilio not configured — skipping SMS to", phone_number);
      return new Response(
        JSON.stringify({ success: false, sent: false, reason: "SMS provider not configured" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const normalizedPhone = normalizePhone(phone_number);

    // Log the attempt (without sensitive data)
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
        JSON.stringify({ success: false, sent: false, reason: "SMS API returned error" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const smsData = await smsResponse.json();
    console.log("[send-sms] SMS sent successfully to", normalizedPhone, "sid:", smsData.sid);

    return new Response(
      JSON.stringify({ success: true, sent: true }),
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
