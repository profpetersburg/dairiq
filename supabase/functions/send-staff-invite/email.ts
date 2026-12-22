export type PreparedInvite = { attempt_id: string; email: string; name: string; code: string; expires_at: string };
export type Outcome = { status: 'accepted'; ref: string } | { status: 'failed' | 'unknown' };
export function staffInviteOrigin(projectUrl: string): string | null {
  const url = projectUrl.replace(/\/$/, '');
  if (url === 'https://qggzkwovufvxcqyuxzla.supabase.co') return 'https://profpetersburg-dairi-f71x.bolt.host';
  if (url === 'https://jnfnoaiacssshqjvzuag.supabase.co') return 'https://dairiq.com';
  return null;
}
export function staffInviteEmail(invite: PreparedInvite, origin: string, fromEmail: string) {
  const expiry = new Intl.DateTimeFormat('en-KE',{ dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Nairobi' }).format(new Date(invite.expires_at));
  return {
    from: `DairiQ <${fromEmail}>`,
    to: [invite.email],
    subject: 'Your DairiQ staff invitation',
    text: `Hello ${invite.name},\n\nYou have been invited to join the DairiQ staff portal.\n\nOpen ${origin}/staff/login and select the invitation option. Use your invited email address (${invite.email}) and this single-use invitation code:\n\n${invite.code}\n\nThe invitation expires on ${expiry} East Africa Time. You will need to verify your email and set up or verify your authenticator app.\n\nKeep the code private. If you did not expect this invitation, contact your DairiQ administrator or ignore this email.\n\nDairiQ\n`,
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
