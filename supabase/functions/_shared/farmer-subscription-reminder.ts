// Farmer lifecycle mail only. Never assume that an old queue row still describes
// the current subscription: the owner, status, billing period and reminder window
// must all still match. No link contains a user id, org id, token or payment data.
export const REMINDER_DESTINATION = "/app/settings?destination=subscription#subscription";
const DAY = 86_400_000;

export type ReminderRow = {
  event_type?: string;
  channel: "IN_APP" | "EMAIL" | "SMS";
  org_id?: string;
  user_id?: string | null;
  dedupe_key?: string | null;
};
export type ReminderPlan = { id: string; name: string; monthly_price: number | string | null; annual_price: number | string | null };
export type ReminderSubscription = {
  org_id: string; plan_id: string; status: string; trial_ends_at: string | null;
  paid_through_at: string | null; grace_period_ends_at: string | null;
};
export type ReminderContext = {
  ownerUserId: string | null;
  organisationName: string | null;
  subscription: ReminderSubscription;
  plan: ReminderPlan;
  starterEligible: boolean;
};
const EVENTS: Record<string, { key: string; period: "trial" | "paid"; days?: number; minDays?: number; expired?: boolean }> = {
  trial_expiring_7d: { key: "trial_7d", period: "trial", days: 7, minDays: 3 },
  trial_expiring_3d: { key: "trial_3d", period: "trial", days: 3, minDays: 1 },
  trial_expiring_1d: { key: "trial_1d", period: "trial", days: 1, minDays: 0 },
  trial_expired: { key: "trial_expired", period: "trial", expired: true },
  subscription_expiring_7d: { key: "sub_7d", period: "paid", days: 7, minDays: 3 },
  subscription_expiring_3d: { key: "sub_3d", period: "paid", days: 3, minDays: 1 },
  subscription_expiring_1d: { key: "sub_1d", period: "paid", days: 1, minDays: 0 },
  payment_overdue: { key: "payment_overdue", period: "paid", expired: true },
  access_restricted: { key: "access_restricted", period: "paid", expired: true },
  subscription_expired: { key: "sub_expired_cancelled", period: "paid", expired: true },
};

export function isFarmerReminder(event: unknown): boolean {
  return typeof event === "string" && Object.prototype.hasOwnProperty.call(EVENTS, event);
}

function validPrice(value: unknown): boolean {
  return (typeof value === "number" || (typeof value === "string" && value.trim() !== "")) && Number.isFinite(Number(value)) && Number(value) >= 0;
}
export function isFreeReminderPlan(plan: ReminderPlan): boolean {
  return validPrice(plan.monthly_price) && validPrice(plan.annual_price)
    && Number(plan.monthly_price) === 0 && Number(plan.annual_price) === 0;
}
export function isStarterReminderPlan(plan: ReminderPlan): boolean {
  return plan.name.trim().toLowerCase() === "starter" && isFreeReminderPlan(plan);
}

// Use the known application origin belonging to this Supabase project. A
// misconfigured or unknown project must not send farmers to production.
export function subscriptionReminderUrl(supabaseUrl: string | undefined): string | null {
  try {
    const url = new URL(supabaseUrl ?? "");
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    if (url.hostname === "qggzkwovufvxcqyuxzla.supabase.co") return "https://profpetersburg-dairi-f71x.bolt.host" + REMINDER_DESTINATION;
    if (url.hostname === "jnfnoaiacssshqjvzuag.supabase.co") return "https://dairiq.com" + REMINDER_DESTINATION;
  } catch { /* no verified app origin */ }
  return null;
}

export function reminderMatchesCurrentPeriod(row: ReminderRow, context: ReminderContext, now: number): boolean {
  if (!isFarmerReminder(row.event_type) || !row.org_id || !row.user_id || !row.dedupe_key) return false;
  const event = EVENTS[row.event_type!];
  const sub = context.subscription, plan = context.plan;
  if (sub.org_id !== row.org_id || sub.plan_id !== plan.id || context.ownerUserId !== row.user_id
    || !plan.name?.trim() || !validPrice(plan.monthly_price) || !validPrice(plan.annual_price)) return false;
  const when = event.period === "trial" ? sub.trial_ends_at : sub.paid_through_at;
  const end = Date.parse(when || "");
  if (!Number.isFinite(end) || !Number.isFinite(now)) return false;
  // SQL uses extract(epoch from ends_at)::bigint (rounds positive Unix seconds).
  // Legacy unversioned keys cannot prove which billing period they refer to.
  if (row.dedupe_key !== row.org_id + ":" + event.key + ":" + row.channel + ":" + Math.round(end / 1000)) return false;
  if (event.period === "trial") {
    if (context.starterEligible || sub.paid_through_at) return false;
    if (sub.status !== (event.expired ? "EXPIRED" : "TRIAL")) return false;
  } else if (isStarterReminderPlan(plan) && row.event_type !== "subscription_expired" && context.starterEligible) {
    // Suppress Starter reminders only after verified eligibility. A real
    // finite period without perpetual entitlement still needs plan-selection
    // copy, and genuine cancellations still expire. Perpetual Starter itself
    // has no end date, so its old keys fail the period check above.
    return false;
  } else if (row.event_type === "payment_overdue") {
    if (sub.status !== "ACTIVE" || Date.parse(sub.grace_period_ends_at || "") <= now
      || !Number.isFinite(Date.parse(sub.grace_period_ends_at || ""))) return false;
  } else if (sub.status !== (event.expired ? "EXPIRED" : "ACTIVE")) {
    return false;
  }
  if (event.expired) return end <= now;
  return end > now + (event.minDays ?? 0) * DAY && end <= now + (event.days ?? 0) * DAY;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

export type ReminderMail = { subject: string; html: string; text: string };
export function renderFarmerReminder(row: ReminderRow, context: ReminderContext, now: number, supabaseUrl: string | undefined): ReminderMail | null {
  if (!reminderMatchesCurrentPeriod(row, context, now)) return null;
  const url = subscriptionReminderUrl(supabaseUrl);
  if (!url) return null;
  const event = EVENTS[row.event_type!];
  const isTrial = event.period === "trial";
  const expiry = isTrial ? context.subscription.trial_ends_at : context.subscription.paid_through_at;
  const formatter = new Intl.DateTimeFormat("en-KE", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Nairobi" });
  const date = formatter.format(new Date(expiry!)) + " (EAT)";
  const overdue = row.event_type === "payment_overdue";
  const graceDate = overdue ? formatter.format(new Date(context.subscription.grace_period_ends_at!)) + " (EAT)" : null;
  const plan = context.plan.name.trim();
  const organisation = context.organisationName?.trim() || null;
  const freePlan = !isTrial && isFreeReminderPlan(context.plan);
  const subject = isTrial
    ? event.expired ? "Your DairiQ trial has ended" : "Your DairiQ trial ends soon"
    : freePlan ? event.expired ? "Your DairiQ plan has ended" : "Review your DairiQ plan"
    : overdue ? "Your DairiQ subscription renewal is overdue"
    : event.expired ? "Your DairiQ subscription has ended" : "Renew your DairiQ subscription";
  const headline = isTrial
    ? event.expired ? "Let’s get your farm back on track" : "Keep your farm running with DairiQ"
    : event.expired && !overdue ? "Restore your farm workspace" : "Keep your dairy on track";
  const body = isTrial
    ? (event.expired ? "Your free trial has ended." : "Your free trial is coming to an end.") + " Choose an eligible plan in DairiQ to keep access to your farm records and tools. If your herd qualifies for the free Starter plan, you can choose it without paying."
    : (freePlan ? (event.expired ? "Your plan period has ended." : "Your plan period is coming to an end.") : (event.expired ? "Your paid subscription period has ended." : "Your paid subscription period is coming to an end."))
      + (overdue ? (freePlan ? " Choose an eligible plan" : " Renew or choose another eligible plan") + " before your current grace period ends to avoid disruption to your farm workspace."
        : (freePlan ? " Choose an eligible plan" : " Renew or choose another eligible plan") + " in your DairiQ workspace to keep access to your farm records and tools.");
  const cta = isTrial ? "Subscribe now" : freePlan ? "Choose a plan" : "Renew now";
  const note = "Sign in to review your current plans and herd eligibility. If you manage more than one farm, select the correct farm in DairiQ. No payment is taken when you click this link.";
  const expiryLabel = isTrial ? (event.expired ? "Trial ended" : "Trial ends") : event.expired ? "Plan period ended" : "Plan period ends";
  const lines = [
    headline, body, ...(organisation ? ["Organisation: " + organisation] : []),
    "Current plan: " + plan, expiryLabel + ": " + date, ...(graceDate ? ["Grace period ends: " + graceDate] : []), cta + ": " + url,
    note, "DairiQ | Run your dairy with data",
  ];
  return {
    subject,
    text: lines.join("\n\n"),
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:16px;background:#f4f7f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1b2620">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #dbe6df;border-radius:16px;overflow:hidden">
<tr><td style="padding:24px;background:#0d4a36;color:#fff"><p style="margin:0;font-size:24px;font-weight:800">DairiQ</p><p style="margin:6px 0 0;font-size:13px;color:#e1f0e7">Run your dairy with data</p></td></tr>
<tr><td style="padding:26px 24px">
<p style="margin:0;color:#0d4a36;font-weight:600;font-size:13px">Subscription reminder</p>
<h1 style="margin:9px 0 12px;color:#173628;font-size:25px;line-height:1.25">${escapeHtml(headline)}</h1>
<p style="margin:0 0 20px;line-height:1.65;color:#3b4941;font-size:15px">${escapeHtml(body)}</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f0f7f2;border:1px solid #d4e5d8;border-radius:10px">
<tr><td style="padding:16px">${organisation ? `<p style="margin:0 0 13px;color:#4c6053;font-size:13px">Organisation<br><strong style="font-size:15px;color:#173628">${escapeHtml(organisation)}</strong></p>` : ""}
<p style="margin:0 0 13px;color:#4c6053;font-size:13px">Current plan<br><strong style="font-size:17px;color:#173628">${escapeHtml(plan)}</strong></p>
<p style="margin:0;color:#4c6053;font-size:13px">${escapeHtml(expiryLabel)}<br><strong style="font-size:15px;color:#173628">${escapeHtml(date)}</strong></p>
${graceDate ? `<p style="margin:13px 0 0;color:#4c6053;font-size:13px">Grace period ends<br><strong style="font-size:15px;color:#173628">${escapeHtml(graceDate)}</strong></p>` : ""}
</td></tr></table>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:22px 0 12px"><tr><td align="center" bgcolor="#0d4a36" style="border-radius:9px"><a href="${escapeHtml(url)}" style="display:block;padding:16px 20px;color:#fff;font-size:16px;font-weight:700;text-decoration:none;border:1px solid #0d4a36;border-radius:9px">${escapeHtml(cta)}</a></td></tr></table>
<p style="margin:0;font-size:13px;line-height:1.6;color:#55665c">${escapeHtml(note)}</p>
<p style="margin:16px 0 0;font-size:12px;line-height:1.6;overflow-wrap:anywhere;color:#4c6053">Button not working? Open <a href="${escapeHtml(url)}" style="color:#0d4a36">${escapeHtml(url)}</a>.</p>
</td></tr><tr><td style="padding:16px 24px;background:#f0f7f2;color:#4c6053;font-size:12px">Sent by DairiQ to your organisation’s account owner.</td></tr>
</table></body></html>`,
  };
}
