export const staffPasskeyStageProject='https://qggzkwovufvxcqyuxzla.supabase.co';
export const staffPasskeyStageOrigin='https://profpetersburg-dairi-f71x.bolt.host';

export function staffPasskeyEnabled(project:string|undefined,flag:string|undefined,origin:string,secure:boolean,supported:boolean):boolean {
  return project?.replace(/\/$/,'')===staffPasskeyStageProject&&flag==='true'&&origin===staffPasskeyStageOrigin&&secure&&supported;
}

/** A passkey authenticates the account only. The existing server staff gate still decides AAL2/access. */
export function staffPasskeyWorkspaceEligible(accountWorkspace:unknown,staffWorkspace:unknown):boolean {
  if(accountWorkspace!=='staff'||!staffWorkspace||typeof staffWorkspace!=='object')return false;
  const status=(staffWorkspace as {status?:unknown}).status;
  return status==='mfa_required'||status==='ready';
}

export function verifiedStaffPasskeyManagement(workspace:unknown,expectedStaffCode:string):boolean {
  if(!workspace||typeof workspace!=='object')return false;
  const data=workspace as {status?:unknown;staff?:{staffCode?:unknown}};
  return data.status==='ready'&&data.staff?.staffCode===expectedStaffCode;
}

// Mobile is a UX constraint, not an authorization proof. Browser/device detection
// may be spoofed; server-issued assurance and staff role remain authoritative.
export function staffMobileDevice(userAgent:string,platform:string,touchPoints:number,mobileHint=false):boolean {
  return mobileHint || /Android|iPhone|iPad|iPod/i.test(userAgent)
    || (/Mac/i.test(platform)&&touchPoints>1);
}
