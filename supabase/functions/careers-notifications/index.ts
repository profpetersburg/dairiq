import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;",
}[char] || char));

async function sendEmail(apiKey: string, from: string, to: string, subject: string, html: string, bcc: string[] = []) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], ...(bcc.length ? { bcc } : {}), subject, html }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(String(payload?.message || `Resend returned ${response.status}`).slice(0, 400));
  return String(payload?.id || "");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const { applicationId } = await req.json();
    if (typeof applicationId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(applicationId)) {
      return json({ error: "Invalid application reference" }, 400);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const resendKey = Deno.env.get("RESEND_API_KEY");
    if (!supabaseUrl || !serviceKey || !resendKey) {
      console.error("[careers-notifications] Required server configuration is missing");
      return json({ error: "Email service is temporarily unavailable" }, 503);
    }

    const admin = createClient(supabaseUrl, serviceKey);
    const { data: application, error: applicationError } = await admin
      .from("job_applications")
      .select("id, vacancy_title, full_name, email, phone, created_at")
      .eq("id", applicationId)
      .maybeSingle();
    if (applicationError || !application) return json({ error: "Application not found" }, 404);

    const { data: priorLogs } = await admin.from("job_application_email_log")
      .select("id").eq("application_id", applicationId).limit(1);
    if (!priorLogs || priorLogs.length === 0) {
      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const [{ count: sameEmailCount }, { count: totalCount }] = await Promise.all([
        admin.from("job_applications").select("id", { count: "exact", head: true })
          .ilike("email", String(application.email).trim()).gte("created_at", oneHourAgo),
        admin.from("job_applications").select("id", { count: "exact", head: true })
          .gte("created_at", oneHourAgo),
      ]);
      if ((sameEmailCount || 0) > 3 || (totalCount || 0) > 40) {
        return json({ error: "Application email limit reached. Please try again later." }, 429);
      }
    }

    const [{ data: settings }, { data: notificationSettings }] = await Promise.all([
      admin.from("site_settings").select("contact_email, from_email").eq("id", 1).maybeSingle(),
      admin.from("careers_notification_settings").select("recipient_emails").eq("id", 1).maybeSingle(),
    ]);
    const configuredRecipients = String(notificationSettings?.recipient_emails || "").split(/[;,\n]+/).map((email) => email.trim()).filter(Boolean);
    const recruitmentRecipients = [...new Set((configuredRecipients.length ? configuredRecipients : [String(settings?.contact_email || "")]).map((email) => email.trim().toLowerCase()).filter(Boolean))];
    const recruitmentEmail = recruitmentRecipients[0] || "";
    const fromEmail = String(settings?.from_email || "noreply@dairiq.app").trim();
    if (recruitmentRecipients.length === 0 || recruitmentRecipients.some((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      console.error("[careers-notifications] Recruitment contact email is not configured");
      return json({ error: "Recruitment notification address is not configured" }, 503);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromEmail)) {
      return json({ error: "Email sender is not configured correctly" }, 503);
    }

    const safeName = escapeHtml(String(application.full_name || ""));
    const safeVacancy = escapeHtml(String(application.vacancy_title || ""));
    const safeEmail = escapeHtml(String(application.email || ""));
    const safePhone = escapeHtml(String(application.phone || "Not provided"));
    const date = new Date(application.created_at).toLocaleString("en-GB", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" });
    const templates: { type: "APPLICANT" | "RECRUITMENT"; recipient: string; bcc?: string[]; subject: string; html: string }[] = [
      {
        type: "APPLICANT",
        recipient: String(application.email).trim(),
        subject: `Application received: ${application.vacancy_title}`,
        html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#17251f"><div style="background:#0d4a36;padding:24px;color:#fff"><h1 style="margin:0;font-size:22px">Thank you for applying to DairiQ</h1></div><div style="padding:24px;border:1px solid #e5e7eb"><p>Hello ${safeName},</p><p>We have received your application for <strong>${safeVacancy}</strong>.</p><p>Our team will review your application and contact you if your experience matches what we are looking for.</p><p>Thank you for your interest in joining DairiQ.</p><p style="color:#64748b;font-size:12px;margin-top:28px">This is an automated confirmation. Please do not reply to this email.</p></div></div>`,
      },
      {
        type: "RECRUITMENT",
        recipient: recruitmentEmail,
        bcc: recruitmentRecipients.slice(1),
        subject: `New careers application: ${application.vacancy_title}`,
        html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#17251f"><div style="background:#0d4a36;padding:24px;color:#fff"><h1 style="margin:0;font-size:22px">New DairiQ job application</h1></div><div style="padding:24px;border:1px solid #e5e7eb"><p>A new application has been submitted through the DairiQ Careers page.</p><p><strong>Vacancy:</strong> ${safeVacancy}<br><strong>Applicant:</strong> ${safeName}<br><strong>Email:</strong> ${safeEmail}<br><strong>Phone:</strong> ${safePhone}<br><strong>Received:</strong> ${escapeHtml(date)} (UTC)</p><p>Sign in to Platform Settings → Careers → Applications to review the application and securely view or download the uploaded CV and cover letter.</p></div></div>`,
      },
    ];

    const outcomes: Record<string, string> = {};
    for (const item of templates) {
      const { error: insertError } = await admin.from("job_application_email_log")
        .upsert({ application_id: applicationId, recipient_type: item.type, recipient_email: item.type === "RECRUITMENT" ? recruitmentRecipients.join(", ") : item.recipient, status: "PENDING", updated_at: new Date().toISOString() }, { onConflict: "application_id,recipient_type", ignoreDuplicates: true });
      if (insertError) throw insertError;

      const staleBefore = new Date(Date.now() - 5 * 60 * 1000).toISOString();
      await admin.from("job_application_email_log").update({ status: "PENDING", updated_at: new Date().toISOString() })
        .eq("application_id", applicationId).eq("recipient_type", item.type).eq("status", "PROCESSING").lt("updated_at", staleBefore);
      const { data: existing } = await admin.from("job_application_email_log").select("attempts")
        .eq("application_id", applicationId).eq("recipient_type", item.type).maybeSingle();
      const { data: claim } = await admin.from("job_application_email_log")
        .update({ status: "PROCESSING", attempts: (existing?.attempts || 0) + 1, last_error: null, recipient_email: item.type === "RECRUITMENT" ? recruitmentRecipients.join(", ") : item.recipient, updated_at: new Date().toISOString() })
        .eq("application_id", applicationId).eq("recipient_type", item.type).in("status", ["PENDING", "FAILED"])
        .select("id").maybeSingle();
      if (!claim) {
        const { data: state } = await admin.from("job_application_email_log").select("status")
          .eq("application_id", applicationId).eq("recipient_type", item.type).maybeSingle();
        outcomes[item.type] = state?.status || "UNKNOWN";
        continue;
      }

      try {
        let providerId = "";
        let deliveryError: unknown = null;
        for (let attempt = 1; attempt <= 2; attempt += 1) {
          try {
            providerId = await sendEmail(resendKey, `DairiQ <${fromEmail}>`, item.recipient, item.subject, item.html, item.bcc || []);
            deliveryError = null;
            break;
          } catch (error) {
            deliveryError = error;
            if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 1000));
          }
        }
        if (deliveryError) throw deliveryError;
        await admin.from("job_application_email_log").update({ status: "SENT", provider_message_id: providerId, sent_at: new Date().toISOString(), updated_at: new Date().toISOString(), last_error: null }).eq("id", claim.id);
        outcomes[item.type] = "SENT";
      } catch (error) {
        const message = String((error as Error)?.message || "Email delivery failed").slice(0, 400);
        await admin.from("job_application_email_log").update({ status: "FAILED", last_error: message, updated_at: new Date().toISOString() }).eq("id", claim.id);
        outcomes[item.type] = "FAILED";
        console.error(`[careers-notifications] ${item.type} delivery failed:`, message);
      }
    }

    const sent = Object.values(outcomes).filter((value) => value === "SENT").length;
    const failed = Object.values(outcomes).filter((value) => value === "FAILED").length;
    return json({ success: failed === 0, outcomes, sent, failed });
  } catch (error) {
    console.error("[careers-notifications] Unexpected error:", (error as Error)?.message);
    return json({ error: "Could not process application notifications" }, 500);
  }
});
