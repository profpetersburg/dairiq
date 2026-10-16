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

const DAIRIQ_LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48" fill="none">
  <rect width="48" height="48" rx="10" fill="#0d4a36"/>
  <text x="24" y="33" text-anchor="middle" font-family="Arial, sans-serif" font-size="28" font-weight="bold" fill="white">Q</text>
</svg>`;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const { email } = await req.json();

    if (!email || !email.trim()) {
      return new Response(
        JSON.stringify({ error: "Email is required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const normalizedEmail = email.trim().toLowerCase();

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const siteUrl = Deno.env.get("SITE_URL") || "https://dairiq.com";
    const redirectUrl = `${siteUrl}/reset-password`;

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Use the SDK's generateLink method (type: "recovery" for password reset)
    const { data, error: linkError } = await adminClient.auth.admin.generateLink({
      type: "recovery",
      email: normalizedEmail,
      options: { redirect_to: redirectUrl },
    });

    if (linkError) {
      console.error("generateLink error:", linkError.message);
      return new Response(
        JSON.stringify({ error: linkError.message }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const actionLink = data?.properties?.action_link;
    if (!actionLink) {
      console.error("No action_link in response:", JSON.stringify(data?.properties || {}));
      return new Response(
        JSON.stringify({ error: "Failed to generate recovery link — no action_link returned" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // The action_link points to Supabase's /auth/v1/verify endpoint, which redirects
    // to redirect_to — but only if redirect_to is in the allowed redirect URLs list.
    // Instead of relying on that, extract the token_hash and build a direct link
    // to our reset-password page with the token_hash and type params.
    const verifyUrl = new URL(actionLink);
    const tokenHash = verifyUrl.searchParams.get("token");
    const linkType = verifyUrl.searchParams.get("type") || "recovery";
    const recoveryUrl = `${siteUrl}/reset-password?token_hash=${encodeURIComponent(tokenHash || "")}&type=${encodeURIComponent(linkType)}`;
    if (!tokenHash) {
      console.error("No token in action_link:", actionLink);
      return new Response(
        JSON.stringify({ error: "Failed to generate recovery link — no token in action_link" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Fetch from_email from site_settings
    let fromEmail = "noreply@dairiq.com";
    const { data: settings } = await adminClient
      .from("site_settings")
      .select("from_email")
      .eq("id", 1)
      .maybeSingle();
    if (settings?.from_email) {
      fromEmail = settings.from_email;
    }

    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    if (!resendApiKey) {
      return new Response(
        JSON.stringify({
          success: true,
          emailSent: false,
          message: "RESEND_API_KEY is not configured. The reset link was generated but no email was sent.",
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const emailHtml = `
      <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto;">
        <div style="background: #0d4a36; color: white; padding: 20px; text-align: center; border-radius: 8px 8px 0 0;">
          <img src="data:image/svg+xml;base64,${btoa(DAIRIQ_LOGO_SVG)}" alt="DairiQ" width="48" height="48" style="margin-bottom: 8px;" />
          <h1 style="margin: 0; font-size: 22px;">DairiQ</h1>
        </div>
        <div style="padding: 24px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 8px 8px;">
          <h2 style="margin-top: 0;">Reset your password</h2>
          <p style="color: #4b5563; line-height: 1.5;">
            We received a request to reset your DairiQ account password. Click the button below to set a new password.
          </p>
          <a href="${escapeHtml(recoveryUrl)}"
             style="display: inline-block; background: #0d4a36; color: white; padding: 12px 32px; border-radius: 6px; text-decoration: none; font-weight: 600; margin: 16px 0;">
            Reset Password
          </a>
          <p style="color: #4b5563; line-height: 1.5; font-size: 14px;">
            If the button doesn't work, copy and paste this link into your browser:
          </p>
          <p style="color: #6b7280; font-size: 12px; word-break: break-all; background: #f9fafb; padding: 10px 12px; border-radius: 6px;">
            ${escapeHtml(recoveryUrl)}
          </p>
          <p style="color: #9ca3af; font-size: 12px; margin-top: 24px;">
            This link expires in 1 hour. If you didn't request a password reset, you can safely ignore this email — your password will not be changed.
          </p>
        </div>
        <div style="text-align: center; padding: 16px; color: #9ca3af; font-size: 12px;">
          DairiQ — Smart Dairy Farm Management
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
        to: [normalizedEmail],
        subject: "Reset your DairiQ password",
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
          message: "Reset link generated but email delivery failed. The from-email domain may not be verified in Resend.",
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    return new Response(
      JSON.stringify({ success: true, emailSent: true }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    console.error("send-password-reset error:", err);
    return new Response(
      JSON.stringify({ error: "Internal error", detail: String(err) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
