import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function escapeHtml(str: string): string {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatCurrency(amount: number, currency: string): string {
  const symbol = currency === "KES" ? "KES" : currency === "NGN" ? "₦" : currency === "USD" ? "$" : currency;
  return `${symbol} ${Number(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  } catch {
    return iso;
  }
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
    const { paymentId } = await req.json();

    if (!paymentId) {
      return new Response(
        JSON.stringify({ error: "Missing required field: paymentId" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Only callable with the service-role key (internal calls from other edge functions)
    const authHeader = req.headers.get("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return new Response(
        JSON.stringify({ error: "Unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Check if receipt emails are enabled in platform settings
    const { data: settings } = await supabase
      .from("site_settings")
      .select("receipt_emails_enabled, from_email")
      .eq("id", 1)
      .maybeSingle();

    if (settings && settings.receipt_emails_enabled === false) {
      return new Response(
        JSON.stringify({ success: true, skipped: true, message: "Receipt emails are disabled in platform settings" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Fetch the payment record with plan and org details
    const { data: payment, error: payErr } = await supabase
      .from("payments")
      .select(`
        id, amount, currency, payment_method, provider, status, billing_cycle,
        completed_at, created_at, mpesa_receipt_number, paystack_reference,
        plan_id, org_id, user_id
      `)
      .eq("id", paymentId)
      .maybeSingle();

    if (payErr || !payment) {
      return new Response(
        JSON.stringify({ error: "Payment not found" }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    if (payment.status !== "COMPLETED") {
      return new Response(
        JSON.stringify({ success: true, skipped: true, message: "Payment is not completed — skipping receipt" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Get plan name
    const { data: plan } = await supabase
      .from("subscription_plans")
      .select("name")
      .eq("id", payment.plan_id)
      .maybeSingle();

    // Get org name
    const { data: org } = await supabase
      .from("organisations")
      .select("name")
      .eq("id", payment.org_id)
      .maybeSingle();

    // Get the user's email
    const { data: userData } = await supabase.auth.admin.getUserById(payment.user_id);
    const recipientEmail = userData?.user?.email;

    if (!recipientEmail) {
      return new Response(
        JSON.stringify({ success: true, skipped: true, message: "No email address found for user" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Generate an invoice number from the payment ID (first 8 chars, uppercase)
    const invoiceNumber = `DQ-INV-${payment.id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;

    // Determine the transaction reference
    const txRef = payment.paystack_reference || payment.mpesa_receipt_number || payment.id;
    const methodLabel = payment.provider === "paystack" ? "Card (Paystack)" : payment.provider === "mpesa" ? "M-Pesa" : payment.payment_method;
    const planName = plan?.name || "DairiQ Subscription";
    const orgName = org?.name || "Your Organisation";
    const cycleLabel = payment.billing_cycle === "annual" ? "Annual" : "Monthly";
    const completedDate = payment.completed_at ? formatDate(payment.completed_at) : formatDate(new Date().toISOString());
    const fromEmail = settings?.from_email || "noreply@dairiq.com";

    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    if (!resendApiKey) {
      console.error("[send-payment-receipt] RESEND_API_KEY not configured");
      return new Response(
        JSON.stringify({ success: true, emailSent: false, message: "Email sending is not configured (RESEND_API_KEY missing)" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const emailHtml = `
      <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto;">
        <div style="background: #0d4a36; color: white; padding: 20px; text-align: center; border-radius: 8px 8px 0 0;">
          <img src="data:image/svg+xml;base64,${btoa(DAIRIQ_LOGO_SVG)}" alt="DairiQ" width="48" height="48" style="margin-bottom: 8px;" />
          <h1 style="margin: 0; font-size: 22px;">Payment Receipt</h1>
        </div>
        <div style="padding: 24px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 8px 8px;">
          <p style="color: #4b5563; line-height: 1.6; font-size: 14px; margin-top: 0;">
            Thank you for your payment. Your subscription is now active.
          </p>

          <div style="margin: 20px 0; padding: 16px; background: #f9fafb; border-radius: 8px;">
            <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
              <tr>
                <td style="padding: 6px 0; color: #6b7280; width: 40%;">Invoice Number</td>
                <td style="padding: 6px 0; font-weight: 600; color: #111827;">${escapeHtml(invoiceNumber)}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #6b7280;">Date</td>
                <td style="padding: 6px 0; font-weight: 600; color: #111827;">${escapeHtml(completedDate)}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #6b7280;">Organisation</td>
                <td style="padding: 6px 0; font-weight: 600; color: #111827;">${escapeHtml(orgName)}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #6b7280;">Plan</td>
                <td style="padding: 6px 0; font-weight: 600; color: #111827;">${escapeHtml(planName)} (${escapeHtml(cycleLabel)})</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #6b7280;">Payment Method</td>
                <td style="padding: 6px 0; font-weight: 600; color: #111827;">${escapeHtml(methodLabel)}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #6b7280;">Transaction Reference</td>
                <td style="padding: 6px 0; font-weight: 600; color: #111827; font-size: 12px;">${escapeHtml(txRef)}</td>
              </tr>
              <tr style="border-top: 1px solid #e5e7eb;">
                <td style="padding: 10px 0; color: #6b7280; font-weight: 600;">Amount Paid</td>
                <td style="padding: 10px 0; font-weight: 700; color: #0d4a36; font-size: 16px;">${escapeHtml(formatCurrency(payment.amount, payment.currency))}</td>
              </tr>
            </table>
          </div>

          <p style="color: #6b7280; font-size: 13px; line-height: 1.5; margin-top: 16px;">
            You can view your full payment history and manage your subscription from the Settings page in your DairiQ dashboard.
          </p>

          <p style="color: #9ca3af; font-size: 12px; margin-top: 24px;">
            This is an automated receipt from DairiQ. If you have questions about this payment, please contact support.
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
        to: [recipientEmail],
        subject: `Payment Receipt — ${invoiceNumber}`,
        html: emailHtml,
      }),
    });

    if (!emailResponse.ok) {
      const errText = await emailResponse.text();
      console.error("[send-payment-receipt] Resend error:", errText);
      return new Response(
        JSON.stringify({ success: true, emailSent: false, emailError: errText }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    return new Response(
      JSON.stringify({ success: true, emailSent: true, recipient: recipientEmail, invoiceNumber }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    console.error("[send-payment-receipt] Error:", err.message);
    return new Response(
      JSON.stringify({ error: "An unexpected error occurred" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
