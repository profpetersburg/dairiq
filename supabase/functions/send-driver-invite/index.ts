import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return new Response(
        JSON.stringify({ error: "Unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const token = authHeader.replace("Bearer ", "");

    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: `Bearer ${token}` } } },
    );

    const { data: { user }, error: authErr } = await userClient.auth.getUser();
    if (authErr || !user) {
      return new Response(
        JSON.stringify({ error: "Invalid session" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const { email, supplierName, driverName } = await req.json();

    if (!email || !supplierName) {
      return new Response(
        JSON.stringify({ error: "Missing required fields: email, supplierName" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const adminClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Verify the caller is an approved supplier
    const { data: supplier } = await adminClient
      .from("suppliers")
      .select("id, trading_name, legal_name, status")
      .eq("user_id", user.id)
      .maybeSingle();

    if (!supplier || supplier.status !== "APPROVED") {
      return new Response(
        JSON.stringify({ error: "Only approved suppliers can invite drivers" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const siteUrl = Deno.env.get("SITE_URL") || "https://dairiq.com";
    const registerLink = `${siteUrl}/signup?intent=driver`;

    let fromEmail = "noreply@dairiq.com";
    const { data: settings } = await adminClient
      .from("site_settings")
      .select("from_email")
      .eq("id", 1)
      .maybeSingle();
    if (settings?.from_email) {
      fromEmail = settings.from_email;
    }

    const safeSupplierName = escapeHtml(supplierName);
    const safeDriverName = escapeHtml(driverName || email);
    const safeEmail = escapeHtml(email);

    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    if (!resendApiKey) {
      return new Response(
        JSON.stringify({
          success: true,
          emailSent: false,
          message: "Driver invited but email sending is not configured (RESEND_API_KEY missing)",
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const emailHtml = `
      <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto;">
        <div style="background: #0d4a36; color: white; padding: 20px; text-align: center; border-radius: 8px 8px 0 0;">
          <h1 style="margin: 0; font-size: 22px;">DairiQ</h1>
          <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.85;">Driver Invitation</p>
        </div>
        <div style="padding: 24px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 8px 8px;">
          <h2 style="margin-top: 0;">You're invited to drive for ${safeSupplierName}</h2>
          <p style="color: #4b5563; line-height: 1.6; font-size: 14px;">
            Hello ${safeDriverName},
          </p>
          <p style="color: #4b5563; line-height: 1.6; font-size: 14px;">
            <strong>${safeSupplierName}</strong> has invited you to join DairiQ as a delivery driver.
            You'll be able to accept delivery jobs, track your earnings, and manage your availability.
          </p>
          <a href="${registerLink}"
             style="display: inline-block; background: #0d4a36; color: white; padding: 12px 32px; border-radius: 6px; text-decoration: none; font-weight: 600; margin: 16px 0;">
            Register as a Driver
          </a>
          <p style="color: #6b7280; font-size: 13px; line-height: 1.5;">
            Use the email <strong>${safeEmail}</strong> when registering so the invitation links to your account automatically.
          </p>
          <p style="color: #9ca3af; font-size: 12px; margin-top: 24px;">
            If you didn't expect this invitation, you can safely ignore this email.
          </p>
        </div>
      </div>
    `;

    const emailResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: `DairiQ <${fromEmail}>`,
        to: [email],
        subject: `You're invited to drive for ${supplierName} on DairiQ`,
        html: emailHtml,
      }),
    });

    if (!emailResponse.ok) {
      const errText = await emailResponse.text();
      console.error("Resend error:", errText);
      return new Response(
        JSON.stringify({
          success: true,
          emailSent: false,
          emailError: errText,
          message: "Driver invited but email delivery failed.",
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    return new Response(
      JSON.stringify({ success: true, emailSent: true }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: "Internal error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
