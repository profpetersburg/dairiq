import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;",
  })[character] ?? character);
}

const roleCopy: Record<string, { heading: string; intro: string; next: string }> = {
  "farm owner": {
    heading: "Welcome to DairiQ",
    intro: "Your dairy farm journey starts here. Bring your herd records, milk production, animal health and farm finances together in one place.",
    next: "Start by completing your farm profile and adding your animals.",
  },
  supplier: {
    heading: "Welcome to DairiQ Marketplace",
    intro: "Thanks for joining DairiQ as a supplier. You can use the marketplace to present your products and serve dairy farms.",
    next: "Continue to supplier onboarding to add your business details and submit them for verification.",
  },
  driver: {
    heading: "Welcome to DairiQ Deliveries",
    intro: "Thanks for joining the DairiQ delivery network. You will be able to manage your availability, receive delivery offers and track your earnings.",
    next: "Continue to driver onboarding to register your vehicle and licence details.",
  },
  veterinarian: {
    heading: "Welcome to DairiQ Vet Care",
    intro: "Thanks for joining DairiQ as a veterinary professional. DairiQ helps you support farms with animal health records and care.",
    next: "Complete your professional profile so farms can connect with you.",
  },
  "farm team member": {
    heading: "Welcome to DairiQ",
    intro: "You have joined a farm workspace on DairiQ, helping your team manage dairy operations in one place.",
    next: "Open your farm workspace to get started.",
  },
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const { userId, email, accountType } = await req.json();
    if (typeof userId !== "string" || typeof email !== "string" || !userId || !email) {
      return new Response(JSON.stringify({ error: "userId and email are required" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    if (!supabaseUrl || !serviceRoleKey || !resendApiKey) {
      console.error("Welcome email configuration is incomplete");
      return new Response(JSON.stringify({ success: false, reason: "Email service is not configured" }), {
        status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(supabaseUrl, serviceRoleKey);
    const { data: userResult, error: userError } = await admin.auth.admin.getUserById(userId);
    const user = userResult?.user;
    if (userError || !user || user.email?.toLowerCase() !== email.toLowerCase()) {
      return new Response(JSON.stringify({ error: "Signup identity could not be verified" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const createdAt = new Date(user.created_at).getTime();
    if (!Number.isFinite(createdAt) || Date.now() - createdAt > 30 * 60 * 1000 || createdAt > Date.now() + 60_000) {
      return new Response(JSON.stringify({ error: "Welcome email requests are only accepted shortly after signup" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const metadata = user.app_metadata ?? {};
    if (metadata.welcome_email_sent_at) {
      return new Response(JSON.stringify({ success: true, alreadySent: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const selectedType = typeof accountType === "string" && roleCopy[accountType] ? accountType : "farm owner";
    const copy = roleCopy[selectedType];
    const { data: settings } = await admin.from("site_settings").select("from_email").eq("id", 1).maybeSingle();
    const fromEmail = settings?.from_email || "noreply@dairiq.com";
    const safeHeading = escapeHtml(copy.heading);
    const safeIntro = escapeHtml(copy.intro);
    const safeNext = escapeHtml(copy.next);
    const safeEmail = escapeHtml(user.email ?? email);
    const html = `
      <div style="background:#f6f8f4;padding:32px 16px;font-family:Arial,sans-serif;color:#0f2a20">
        <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #e3ece5">
          <div style="background:#0f3d2e;padding:26px;text-align:center;color:#fff">
            <div style="font-size:26px;font-weight:700;letter-spacing:.2px">DairiQ</div>
            <div style="font-size:12px;margin-top:5px;color:#dce6de">Smarter dairy farming</div>
          </div>
          <div style="padding:30px 28px">
            <h1 style="font-size:23px;margin:0 0 16px;color:#0f3d2e">${safeHeading}</h1>
            <p style="font-size:15px;line-height:1.7;color:#34443b">Hello,</p>
            <p style="font-size:15px;line-height:1.7;color:#34443b">${safeIntro}</p>
            <div style="background:#f6f8f4;border-left:3px solid #2f7d57;padding:14px 16px;margin:22px 0;font-size:14px;line-height:1.6">${safeNext}</div>
            <a href="${Deno.env.get("SITE_URL") || "https://dairiq.com"}/signin" style="display:inline-block;background:#0f3d2e;color:#fff;padding:13px 22px;border-radius:7px;text-decoration:none;font-weight:700">Sign in to DairiQ</a>
            <p style="font-size:12px;line-height:1.6;color:#7a877e;margin-top:28px">This email was sent to ${safeEmail} because an account was created using this address. If you did not create this account, you can ignore this message.</p>
          </div>
        </div>
      </div>`;

    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
        // Resend enforces one successful send per account for this stable key.
        // Signup requests are limited to 30 minutes after Auth user creation.
        "Idempotency-Key": `dairiq-welcome-${userId}`,
      },
      body: JSON.stringify({
        from: `DairiQ <${fromEmail}>`,
        to: [user.email],
        subject: "Welcome to DairiQ",
        html,
      }),
    });
    if (!response.ok) {
      const detail = await response.text();
      console.error("Resend welcome email failed:", detail);
      return new Response(JSON.stringify({ success: false, reason: "Email provider rejected the message" }), {
        status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const sentAt = new Date().toISOString();
    const { error: updateError } = await admin.auth.admin.updateUserById(userId, {
      app_metadata: { ...metadata, welcome_email_sent_at: sentAt, welcome_email_type: selectedType },
    });
    if (updateError) console.error("Could not mark welcome email as sent:", updateError.message);

    return new Response(JSON.stringify({ success: true, sent: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Welcome email error:", error);
    return new Response(JSON.stringify({ error: "Internal error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
