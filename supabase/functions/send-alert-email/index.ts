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

const ALERT_CONFIG: Record<string, { icon: string; color: string }> = {
  low_feed: { icon: "📦", color: "#f59e0b" },
  pregnancy_confirmed: { icon: "✓", color: "#16a34a" },
  calving_recorded: { icon: "🐄", color: "#16a34a" },
  expected_calving_near: { icon: "📅", color: "#f59e0b" },
  health_treatment: { icon: "💊", color: "#dc2626" },
  low_milk_production: { icon: "🥛", color: "#f59e0b" },
  animal_status_change: { icon: "🔄", color: "#6366f1" },
};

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

    const { farmId, alertType, subject, message } = await req.json();

    if (!farmId || !alertType || !subject || !message) {
      return new Response(
        JSON.stringify({ error: "Missing required fields: farmId, alertType, subject, message" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const adminClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Verify the caller is a farm member
    const { data: membership } = await adminClient
      .from("farm_memberships")
      .select("id, role, status")
      .eq("farm_id", farmId)
      .eq("user_id", user.id)
      .eq("status", "ACTIVE")
      .maybeSingle();

    if (!membership) {
      return new Response(
        JSON.stringify({ error: "You are not a member of this farm" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Check if this alert type is enabled
    const { data: pref } = await adminClient
      .from("alert_preferences")
      .select("enabled")
      .eq("farm_id", farmId)
      .eq("alert_type", alertType)
      .maybeSingle();

    if (pref && !pref.enabled) {
      return new Response(
        JSON.stringify({ success: true, skipped: true, message: "Alert type is disabled for this farm" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Get all active farm members
    const { data: memberships } = await adminClient
      .from("farm_memberships")
      .select("user_id")
      .eq("farm_id", farmId)
      .eq("status", "ACTIVE");

    if (!memberships || memberships.length === 0) {
      return new Response(
        JSON.stringify({ success: true, skipped: true, message: "No active farm members to notify" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Check if specific recipients are configured for this alert type
    const { data: recipients } = await adminClient
      .from("alert_recipients")
      .select("user_id, enabled")
      .eq("farm_id", farmId)
      .eq("alert_type", alertType);

    let userIds: string[];
    if (recipients && recipients.length > 0) {
      // Use only members explicitly enabled in alert_recipients
      const enabledSet = new Set(
        recipients.filter((r) => r.enabled).map((r) => r.user_id)
      );
      userIds = memberships
        .filter((m) => enabledSet.has(m.user_id))
        .map((m) => m.user_id);
    } else {
      // No recipient overrides configured — send to all active members (backward compatible)
      userIds = memberships.map((m) => m.user_id);
    }
    const { data: emailRows } = await adminClient
      .rpc("get_user_emails", { p_user_ids: userIds });

    const recipientEmails = (emailRows || [])
      .map((r: any) => r.email)
      .filter(Boolean);

    if (recipientEmails.length === 0) {
      return new Response(
        JSON.stringify({ success: true, skipped: true, message: "No email addresses found for farm members" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Get farm name
    const { data: farmRow } = await adminClient
      .from("farms")
      .select("name")
      .eq("id", farmId)
      .maybeSingle();

    const farmName = farmRow?.name || "Your Farm";

    // Get from_email
    let fromEmail = "noreply@dairiq.com";
    const { data: settings } = await adminClient
      .from("site_settings")
      .select("from_email")
      .eq("id", 1)
      .maybeSingle();
    if (settings?.from_email) {
      fromEmail = settings.from_email;
    }

    const safeSubject = escapeHtml(subject);
    const safeMessage = escapeHtml(message);
    const safeFarmName = escapeHtml(farmName);
    const alertCfg = ALERT_CONFIG[alertType] || { icon: "🔔", color: "#6366f1" };

    // Log the alert
    await adminClient.from("alert_log").insert({
      farm_id: farmId,
      alert_type: alertType,
      subject,
      message,
      recipients: recipientEmails,
      status: "pending",
    });

    // Try to send via Resend
    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    if (!resendApiKey) {
      // Update log as failed
      await adminClient.from("alert_log")
        .update({ status: "failed" })
        .eq("farm_id", farmId)
        .eq("alert_type", alertType)
        .order("created_at", { ascending: false })
        .limit(1);

      return new Response(
        JSON.stringify({
          success: true,
          emailSent: false,
          message: "Alert logged but email sending is not configured (RESEND_API_KEY missing)",
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const emailHtml = `
      <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto;">
        <div style="background: #0d4a36; color: white; padding: 20px; text-align: center; border-radius: 8px 8px 0 0;">
          <img src="data:image/svg+xml;base64,${btoa(DAIRIQ_LOGO_SVG)}" alt="DairiQ" width="48" height="48" style="margin-bottom: 8px;" />
          <h1 style="margin: 0; font-size: 22px;">DairiQ Alert</h1>
          <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.85;">${safeFarmName}</p>
        </div>
        <div style="padding: 24px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 8px 8px;">
          <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 16px;">
            <span style="font-size: 24px;">${alertCfg.icon}</span>
            <h2 style="margin: 0; font-size: 18px; color: ${alertCfg.color};">${safeSubject}</h2>
          </div>
          <p style="color: #4b5563; line-height: 1.6; font-size: 14px;">${safeMessage}</p>
          <div style="margin-top: 20px; padding: 12px 16px; background: #f9fafb; border-radius: 6px;">
            <p style="margin: 0; font-size: 13px; color: #6b7280;">
              This alert was generated from your DairiQ farm management dashboard.
              You can manage alert preferences in Admin Centre &gt; Alerts.
            </p>
          </div>
          <p style="color: #9ca3af; font-size: 12px; margin-top: 24px;">
            You received this email because you are a member of ${safeFarmName} on DairiQ.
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
        to: recipientEmails,
        subject: `${farmName} - ${subject}`,
        html: emailHtml,
      }),
    });

    if (!emailResponse.ok) {
      const errText = await emailResponse.text();
      console.error("Resend error:", errText);
      await adminClient.from("alert_log")
        .update({ status: "failed" })
        .eq("farm_id", farmId)
        .eq("alert_type", alertType)
        .order("created_at", { ascending: false })
        .limit(1);

      return new Response(
        JSON.stringify({
          success: true,
          emailSent: false,
          emailError: errText,
          message: "Alert logged but email delivery failed.",
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Update log as sent
    await adminClient.from("alert_log")
      .update({ status: "sent" })
      .eq("farm_id", farmId)
      .eq("alert_type", alertType)
      .order("created_at", { ascending: false })
      .limit(1);

    return new Response(
      JSON.stringify({
        success: true,
        emailSent: true,
        recipients: recipientEmails.length,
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
