import { createClient } from "npm:@supabase/supabase-js@2.58.0";
import { isFarmerReminder, isStarterReminderPlan, reminderMatchesCurrentPeriod, renderFarmerReminder, subscriptionReminderUrl, type ReminderContext, type ReminderMail, type ReminderPlan, type ReminderSubscription } from "../_shared/farmer-subscription-reminder.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function serviceClient() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function emailHtml(subject: string, body: string): string {
  return `
    <div style="font-family: -apple-system, Segoe UI, Roboto, sans-serif; max-width: 560px; margin: 0 auto;">
      <div style="background: #0d4a36; color: #ffffff; padding: 20px; border-radius: 8px 8px 0 0;">
        <h1 style="margin: 0; font-size: 20px; font-weight: 700;">DairiQ</h1>
      </div>
      <div style="padding: 24px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 8px 8px;">
        <h2 style="margin: 0 0 12px; font-size: 17px; color: #111827;">${escapeHtml(subject)}</h2>
        <p style="margin: 0; color: #374151; line-height: 1.6; font-size: 14px;">${escapeHtml(body)}</p>
        <p style="margin: 24px 0 0; color: #9ca3af; font-size: 12px;">
          Sent by DairiQ. Open your workspace to review this notification.
        </p>
      </div>
    </div>
  `;
}

type NotificationRow = {
  id: string;
  channel: "IN_APP" | "EMAIL" | "SMS";
  subject: string;
  body: string;
  user_id: string | null;
  org_id?: string;
  event_type?: string;
  attempts?: number;
  claimed_at?: string | null;
  dedupe_key?: string | null;
};

type QueueDelivery = { ok: boolean; ref?: string; error?: string; skip?: boolean; stop?: boolean };
type PreparedReminder = { mail?: ReminderMail; error?: QueueDelivery };
const staleReminder = (): PreparedReminder => ({ error: { ok: false, skip: true, error: "Skipped: subscription reminder no longer current or missing verified period" } });

async function prepareFarmerReminder(
  supabase: ReturnType<typeof serviceClient>, row: NotificationRow,
): Promise<PreparedReminder> {
  // Only versioned lifecycle rows prove which period was queued. Historical
  // rows have no exact expiry in their keys and should never be replayed.
  if (!row.org_id || !row.user_id || !/:\d+$/.test(row.dedupe_key || "")) return staleReminder();
  const [orgResult, subscriptionResult] = await Promise.all([
    supabase.from("organisations").select("owner_user_id,name").eq("id", row.org_id).maybeSingle(),
    supabase.from("org_subscriptions")
      .select("org_id,plan_id,status,trial_ends_at,paid_through_at,grace_period_ends_at,subscription_plans!org_subscriptions_plan_id_fkey(id,name,monthly_price,annual_price)")
      .eq("org_id", row.org_id).maybeSingle(),
  ]);
  if (orgResult.error || subscriptionResult.error) {
    return { error: { ok: false, error: "Could not verify current subscription reminder context" } };
  }
  const org = orgResult.data, sub = subscriptionResult.data;
  if (!org || !sub || org.owner_user_id !== row.user_id) return staleReminder();
  // Protect against either PostgREST relation representation without guessing.
  const relation = sub.subscription_plans;
  const plan = (Array.isArray(relation) ? relation.length === 1 ? relation[0] : null : relation) as ReminderPlan | null;
  if (!plan || typeof plan.name !== "string") return staleReminder();
  const context: ReminderContext = {
    ownerUserId: org.owner_user_id, organisationName: org.name,
    subscription: sub as ReminderSubscription, plan, starterEligible: false,
  };
  if (!reminderMatchesCurrentPeriod(row, context, Date.now())) return staleReminder();
  if (isStarterReminderPlan(plan) && (row.event_type?.startsWith("trial_") || row.event_type === "access_restricted")) {
    // Check actual organisation-wide herd eligibility, not a static plan name.
    const { data: eligible, error } = await supabase.rpc("is_eligible_perpetual_starter", {
      p_org_id: row.org_id, p_plan_id: plan.id,
    });
    if (error || typeof eligible !== "boolean") {
      // A worker-first deployment can briefly precede the lifecycle migration.
      // Missing RPC is configuration, not permission to send a misleading mail.
      const missingRpc = error?.code === "PGRST202" || error?.code === "42883";
      return { error: { ok: false, error: missingRpc ? "Starter eligibility service not configured" : "Could not verify Starter plan eligibility" } };
    }
    if (eligible) return staleReminder();
  }
  if (row.channel !== "EMAIL") return {};
  const project = Deno.env.get("SUPABASE_URL");
  if (!subscriptionReminderUrl(project)) {
    return { error: { ok: false, error: "Subscription reminder destination not configured" } };
  }
  const mail = renderFarmerReminder(row, context, Date.now(), project);
  return mail ? { mail } : staleReminder();
}

async function sendEmail(
  supabase: ReturnType<typeof serviceClient>,
  row: NotificationRow,
  mail?: ReminderMail,
): Promise<QueueDelivery> {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  if (!apiKey) return { ok: false, error: "Email provider not configured" };

  if (!row.user_id) return { ok: false, error: "No user_id for email recipient" };

  const { data: user } = await supabase.auth.admin.getUserById(row.user_id);
  if (!user?.user?.email) return { ok: false, error: "No email address on file" };

  const subject = mail?.subject || row.subject || "DairiQ notification";
  const { data: siteSettings } = await supabase
    .from("site_settings")
    .select("from_email")
    .eq("id", 1)
    .maybeSingle();
  const fromEmail = siteSettings?.from_email || "noreply@dairiq.app";
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": (row.dedupe_key || row.id).slice(0, 256),
    },
    body: JSON.stringify({
      from: `DairiQ <${fromEmail}>`,
      to: [user.user.email],
      subject,
      html: mail?.html ?? emailHtml(subject, row.body),
      ...(mail ? { text: mail.text } : {}),
    }),
  });

  if (!response.ok) {
    if (mail) {
      // A provider response can echo recipient details; do not log that payload.
      console.error("[subscription-notifications] Farmer reminder provider error", response.status);
    } else {
      const text = await response.text();
      console.error("[subscription-notifications] Resend error", response.status, text);
    }
    return { ok: false, error: "Email provider rejected the message" };
  }

  const data = await response.json();
  return { ok: true, ref: data.id };
}

async function sendSms(
  supabase: ReturnType<typeof serviceClient>,
  row: NotificationRow,
): Promise<{ ok: boolean; ref?: string; error?: string }> {
  const accountSid = Deno.env.get("TWILIO_ACCOUNT_SID");
  const authToken = Deno.env.get("TWILIO_AUTH_TOKEN");
  const from = Deno.env.get("TWILIO_PHONE_NUMBER");

  if (!accountSid || !authToken || !from) {
    return { ok: false, error: "SMS provider not configured" };
  }

  if (!row.user_id) return { ok: false, error: "No user_id for SMS recipient" };

  const { data: settings } = await supabase
    .from("user_2fa_settings")
    .select("two_factor_phone")
    .eq("user_id", row.user_id)
    .maybeSingle();

  const phone = settings?.two_factor_phone;
  if (!phone) return { ok: false, error: "No phone number on file" };

  const normalized = phone.replace(/\s/g, "").replace(/[-()]/g, "");
  const to = normalized.startsWith("+") ? normalized
    : normalized.startsWith("0") ? "+254" + normalized.slice(1)
    : "+" + normalized;

  const form = new URLSearchParams();
  form.append("From", from);
  form.append("To", to);
  form.append("Body", row.body.slice(0, 1600));

  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization: "Basic " + btoa(`${accountSid}:${authToken}`),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
    },
  );

  if (!response.ok) {
    const text = await response.text();
    console.error("[subscription-notifications] Twilio error", response.status, text);
    return { ok: false, error: "SMS provider rejected the message" };
  }

  const data = await response.json();
  return { ok: true, ref: data.sid };
}

async function processQueue(
  supabase: ReturnType<typeof serviceClient>,
  rows: NotificationRow[],
  table: "subscription_notifications" | "vet_subscription_notifications" | "vet_email_outbox",
) {
  let sent = 0;
  let skipped = 0;
  let failed = 0;
  let deferred = 0;

  for (const row of rows) {
    // Atomic status transition prevents two overlapping dispatcher runs from sending the same email.
    const { data: claim, error: claimError } = await supabase.from(table)
      .update({ status: "PROCESSING", claimed_at: new Date().toISOString() })
      .eq("id", row.id).eq("status", "PENDING").select("id").maybeSingle();
    if (claimError || !claim) continue;

    const prepared: PreparedReminder = table === "subscription_notifications" && isFarmerReminder(row.event_type)
      ? await prepareFarmerReminder(supabase, row)
      : {};
    let result: QueueDelivery;
    if (prepared.error) {
      result = prepared.error;
    } else if (row.channel === "IN_APP") {
      result = { ok: true };
    } else if (row.channel === "EMAIL") {
      result = await sendEmail(supabase, row, prepared.mail);
    } else if (row.channel === "SMS") {
      result = await sendSms(supabase, row);
    } else {
      result = { ok: false, error: "Unknown channel" };
    }

    const nextAttempt = (row.attempts ?? 0) + 1;
    const notConfigured = /not configured/.test(result.error ?? "");
    const missingRecipient = /No email address|No user_id/.test(result.error ?? "");
    const retryable = !result.ok && !result.skip && !missingRecipient && (notConfigured || nextAttempt < 5);
    const retryMinutes = notConfigured ? 30 : Math.min(60, 5 * (2 ** Math.max(0, nextAttempt - 1)));
    const updateData: Record<string, unknown> = {
      status: result.ok ? "SENT" : (missingRecipient || result.skip) ? "SKIPPED" : retryable ? "PENDING" : "FAILED",
      attempts: (notConfigured || result.skip) ? (row.attempts ?? 0) : nextAttempt,
      sent_at: result.ok ? new Date().toISOString() : null,
      last_error: result.ok ? null : result.error,
      // vet_email_outbox.scheduled_for is NOT NULL. Keep its existing value for
      // terminal outcomes; only move the schedule when a retry is actually needed.
      claimed_at: null,
    };
    if (retryable) {
      updateData.scheduled_for = new Date(Date.now() + retryMinutes * 60_000).toISOString();
    }
    if (table === "vet_email_outbox") updateData.provider_ref = result.ref || null;
    const { error: updateError } = await supabase.from(table)
      .update(updateData).eq("id", row.id).eq("status", "PROCESSING");
    if (updateError) {
      console.error("[subscription-notifications] queue update failed", table, row.id, updateError.message);
      // Leave the claimed row recoverable by the stale-claim handler.
      continue;
    }

    if (result.ok) sent++;
    else if (missingRecipient || result.skip) skipped++;
    else if (notConfigured) deferred++;
    else failed++;
  }
  return { sent, skipped, failed, deferred };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) {
    return new Response(JSON.stringify({ error: "Not authorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const supabase = serviceClient();
    const { data: authorized, error: authorizationError } = await supabase.rpc(
      "verify_vet_notification_worker_token",
      { p_token: token },
    );
    if (authorizationError || authorized !== true) {
      return new Response(JSON.stringify({ error: "Not authorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const requestBody = await req.clone().json().catch(() => ({}));
    if (requestBody?.action === "health") {
      const { data: mailSettings } = await supabase
        .from("site_settings")
        .select("from_email")
        .eq("id", 1)
        .maybeSingle();
      return new Response(JSON.stringify({
        ok: true,
        dispatcher: "ready",
        emailProviderConfigured: Boolean(Deno.env.get("RESEND_API_KEY")),
        senderConfigured: Boolean(mailSettings?.from_email),
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: lifecycle, error: lifecycleError } = await supabase.rpc("process_vet_subscription_lifecycle");
    if (lifecycleError) {
      console.error("[subscription-notifications] vet lifecycle failed", lifecycleError.message);
      return new Response(JSON.stringify({ error: "Could not process veterinary subscription lifecycle" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Recover rows left PROCESSING by a crashed invocation; do not resend immediately.
    const staleClaim = new Date(Date.now() - 10 * 60_000).toISOString();
    await Promise.all([
      supabase.from("subscription_notifications").update({ status: "PENDING", claimed_at: null })
        .eq("status", "PROCESSING").lt("claimed_at", staleClaim),
      supabase.from("vet_subscription_notifications").update({ status: "PENDING", claimed_at: null })
        .eq("status", "PROCESSING").lt("claimed_at", staleClaim),
      supabase.from("vet_email_outbox").update({ status: "PENDING", claimed_at: null })
        .eq("status", "PROCESSING").lt("claimed_at", staleClaim),
    ]);

    const scheduledFor = new Date().toISOString();
    const [standardQueue, vetQueue, eventEmailQueue] = await Promise.all([
      supabase.from("subscription_notifications")
        .select("id, channel, event_type, subject, body, user_id, org_id, attempts, dedupe_key")
        .eq("status", "PENDING")
        .or(`scheduled_for.is.null,scheduled_for.lte.${scheduledFor}`)
        .order("created_at", { ascending: true })
        .limit(50),
      supabase.from("vet_subscription_notifications")
        .select("id, channel, subject, body, user_id, attempts, dedupe_key")
        .eq("status", "PENDING")
        .lte("scheduled_for", scheduledFor)
        .order("created_at", { ascending: true })
        .limit(50),
      supabase.from("vet_email_outbox")
        .select("id, channel, subject, body, user_id, attempts, dedupe_key")
        .eq("status", "PENDING")
        .lte("scheduled_for", scheduledFor)
        .order("created_at", { ascending: true })
        .limit(100),
    ]);

    if (standardQueue.error || vetQueue.error || eventEmailQueue.error) {
      const message = standardQueue.error?.message || vetQueue.error?.message || eventEmailQueue.error?.message || "Queue read failed";
      console.error("[subscription-notifications] claim failed", message);
      return new Response(JSON.stringify({ error: "Could not claim the notification queue" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const standardRows = (standardQueue.data ?? []) as NotificationRow[];
    const vetRows = (vetQueue.data ?? []) as NotificationRow[];
    const eventEmailRows = (eventEmailQueue.data ?? []) as NotificationRow[];
    const [standardResult, vetResult, eventEmailResult] = await Promise.all([
      processQueue(supabase, standardRows, "subscription_notifications"),
      processQueue(supabase, vetRows, "vet_subscription_notifications"),
      processQueue(supabase, eventEmailRows, "vet_email_outbox"),
    ]);

    return new Response(
      JSON.stringify({
        claimed: standardRows.length + vetRows.length + eventEmailRows.length,
        standard: standardResult,
        veterinaryLifecycle: vetResult,
        veterinaryEvents: eventEmailResult,
        lifecycle,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    console.error("[subscription-notifications] unexpected error", (err as Error).message);
    return new Response(JSON.stringify({ error: "Internal error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
