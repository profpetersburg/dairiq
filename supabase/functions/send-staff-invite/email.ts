export type PreparedInvite = { attempt_id: string; email: string; name: string; code: string; expires_at: string };
export type Outcome = { status: 'accepted'; ref: string } | { status: 'failed' | 'unknown' };
export function staffInviteOrigin(projectUrl: string): string | null {
  const url = projectUrl.replace(/\/$/, '');
  if (url === 'https://qggzkwovufvxcqyuxzla.supabase.co') return 'https://profpetersburg-dairi-f71x.bolt.host';
  if (url === 'https://jnfnoaiacssshqjvzuag.supabase.co') return 'https://dairiq.com';
  return null;
}
function escapeHtml(value: string): string {
  const escapes: Record<string, string> = {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
  return value.replace(/[&<>"']/g, character => escapes[character] ?? character);
}
export function staffInviteEmail(invite: PreparedInvite, origin: string, fromEmail: string) {
  const expiry = new Intl.DateTimeFormat('en-KE',{ dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Nairobi' }).format(new Date(invite.expires_at));
  const link = origin + '/staff/login';
  const steps = [
    'Open Staff sign-in. If you already have a DairiQ account, select Sign in with existing account and use your existing password. If you forgot it, choose Forgot password.',
    'If you are new to DairiQ, select Create my account, enter the work email and invitation code below, and confirm your email if prompted.',
    'Accept your staff invitation using the code, then set up or verify your authenticator app. You will be taken to your staff workspace.',
  ];
  const introduction = 'The DairiQ Super Admin has invited you to join the staff portal. Staff access is invitation-only.';
  const privacy = 'Keep your invitation code private. If you did not expect this invitation, ignore it or contact your DairiQ administrator.';
  return {
    from: `DairiQ <${fromEmail}>`,
    to: [invite.email],
    subject: 'Accept your DairiQ staff invitation',
    text: `Hello ${invite.name},\n\n${introduction}\n\nAccept your DairiQ staff invitation: ${link}\n\nWork email: ${invite.email}\nInvitation code:\n${invite.code}\nExpires: ${expiry} East Africa Time.\n\n${steps.map((step,index)=>`${index+1}. ${step}`).join('\n')}\n\n${privacy}\n\nDairiQ\n`,
    html: `<div style="font-family:Arial,sans-serif;color:#152d25;max-width:560px;margin:auto;padding:24px"><h1 style="font-size:24px">You're invited to DairiQ Staff</h1><p>Hello ${escapeHtml(invite.name)},</p><p>${introduction}</p><p style="margin:24px 0"><a href="${escapeHtml(link)}" style="display:inline-block;padding:14px 22px;border-radius:8px;background:#0d4a36;color:#fff;text-decoration:none;font-weight:bold">Accept your DairiQ staff invitation</a></p><p style="font-size:13px;overflow-wrap:anywhere">If the button doesn't work: <a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p><p><strong>Work email:</strong> ${escapeHtml(invite.email)}</p><p><strong>Invitation code</strong></p><div style="font-family:monospace;background:#eff5f1;padding:14px;border-radius:6px;overflow-wrap:anywhere;word-break:break-all">${escapeHtml(invite.code)}</div><p><strong>Expires:</strong> ${escapeHtml(expiry)} East Africa Time.</p><ol style="padding-left:24px;line-height:1.6">${steps.map(step=>'<li style="margin-bottom:12px">'+escapeHtml(step)+'</li>').join('')}</ol><p style="font-size:13px;color:#4b5563">${privacy}</p><p>DairiQ</p></div>`,
  };
}
export async function submitStaffInvite(invite: PreparedInvite, origin: string, sender: string, key: string, send: typeof fetch = fetch): Promise<Outcome> {
  try {
    const response = await send('https://api.resend.com/emails', {
      method:'POST',
      headers:{ Authorization:`Bearer ${key}`, 'Content-Type':'application/json', 'Idempotency-Key':`staff-invitation/${invite.attempt_id}` },
      body:JSON.stringify(staffInviteEmail(invite,origin,sender)),
      signal:AbortSignal.timeout(12000),
    });
    if (!response.ok) return { status: response.status>=500 || response.status===409 || response.status===429 ? 'unknown' : 'failed' };
    const data = await response.json();
    return typeof data.id==='string' && data.id.length>0 && data.id.length<=200 ? {status:'accepted',ref:data.id} : {status:'unknown'};
  } catch {
    // A timeout or malformed response does not establish that the email was not accepted.
    return {status:'unknown'};
  }
}
