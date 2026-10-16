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
    // Verify the caller is authenticated
    const authHeader = req.headers.get("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return new Response(
        JSON.stringify({ error: "Unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const token = authHeader.replace("Bearer ", "");

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: `Bearer ${token}` } } },
    );

    // Verify the JWT is valid
    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) {
      return new Response(
        JSON.stringify({ error: "Invalid session" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const { invitationId, email, farmName, roleName, invitedByName, token: inviteToken } = await req.json();

    if (!email || !farmName || !inviteToken) {
      return new Response(
        JSON.stringify({ error: "Missing required fields" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Verify the invitation exists and belongs to the caller
    const adminClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: invitation, error: inviteErr } = await adminClient
      .from("farm_invitations")
      .select("id, invited_by, farm_id, status")
      .eq("id", invitationId)
      .eq("token", inviteToken)
      .maybeSingle();

    if (inviteErr || !invitation) {
      return new Response(
        JSON.stringify({ error: "Invitation not found" }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    if (invitation.invited_by !== user.id) {
      return new Response(
        JSON.stringify({ error: "You are not authorized to send this invitation" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Build the invitation link — use the request origin so it works on any deployed domain
    const origin = new URL(req.url).origin;
    const siteUrl = Deno.env.get("SITE_URL") || "https://dairiq.com";
    const inviteLink = `${siteUrl}/signin?invite=${inviteToken}`;

    // Fetch from_email from site_settings (admin-configurable sender)
    let fromEmail = "noreply@dairiq.com";
    const { data: settings } = await adminClient
      .from("site_settings")
      .select("from_email")
      .eq("id", 1)
      .maybeSingle();
    if (settings?.from_email) {
      fromEmail = settings.from_email;
    }

    // Escape all user-supplied values to prevent HTML injection
    const safeFarmName = escapeHtml(farmName);
    const safeRoleName = escapeHtml(roleName);
    const safeInvitedByName = escapeHtml(invitedByName);

    // Try to send via Resend if API key is configured
    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    if (resendApiKey) {
      const emailResponse = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: `DairiQ <${fromEmail}>`,
          to: [email],
          subject: `You're invited to join ${safeFarmName} on DairiQ`,
          html: `
            <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto;">
              <div style="background: #0d4a36; color: white; padding: 20px; text-align: center; border-radius: 8px 8px 0 0;">
                <h1 style="margin: 0; font-size: 24px;">DairiQ</h1>
              </div>
              <div style="padding: 24px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 8px 8px;">
                <h2 style="margin-top: 0;">You're invited!</h2>
                <p style="color: #4b5563; line-height: 1.5;">
                  <strong>${safeInvitedByName}</strong> has invited you to join
                  <strong>${safeFarmName}</strong> as a <strong>${safeRoleName}</strong>.
                </p>
                <p style="color: #4b5563; line-height: 1.5;">
                  DairiQ helps dairy farmers manage their herd, milk production, health, and finances in one place.
                </p>
                <a href="${inviteLink}"
                   style="display: inline-block; background: #0d4a36; color: white; padding: 12px 32px; border-radius: 6px; text-decoration: none; font-weight: 600; margin: 16px 0;">
                  Accept Invitation
                </a>
                <p style="color: #9ca3af; font-size: 12px; margin-top: 24px;">
                  If you didn't expect this invitation, you can safely ignore this email.
                </p>
              </div>
            </div>
          `,
        }),
      });

      if (!emailResponse.ok) {
        const errText = await emailResponse.text();
        console.error("Resend error:", errText);
        return new Response(
          JSON.stringify({
            success: true,
            emailSent: false,
            inviteLink,
            emailError: errText,
            message: "Invitation created but email delivery failed. The from-email domain may not be verified in Resend. Share the link manually or update the from-email in Admin > Contact Settings.",
          }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }

      return new Response(
        JSON.stringify({ success: true, emailSent: true, inviteLink }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // No Resend API key configured
    return new Response(
      JSON.stringify({
        success: true,
        emailSent: false,
        inviteLink,
        emailError: "RESEND_API_KEY is not configured",
        message: "Invitation created but email sending is not set up. Share the link manually.",
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: "Internal error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
