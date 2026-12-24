import { supabase } from '@/lib/supabase';
import { staffSessionIdentity } from '@/lib/staff-session-identity';
import { staffPasskeyEnabled,staffMobileDevice,staffPasskeyWorkspaceEligible,verifiedStaffPasskeyManagement } from '@/lib/staff-passkey-policy';
import type { GoTrueClient, PasskeyListItem } from 'staff-passkey-auth';

const project=process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/,'')??'';
const anonKey=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY??'';
export type StaffPasskeyItem=Pick<PasskeyListItem,'id'|'friendly_name'|'created_at'|'last_used_at'>;

export function canManageStaffPasskeys() {
  return typeof window!=='undefined'&&staffPasskeyEnabled(project,process.env.NEXT_PUBLIC_STAFF_PASSKEYS_ENABLED,
    window.location.origin,window.isSecureContext,true)&&Boolean(anonKey);
}
export function canUseStaffPasskeys() {
  if(!canManageStaffPasskeys()||typeof window.PublicKeyCredential==='undefined'||!navigator.credentials)return false;
  const nav=navigator as Navigator & {userAgentData?:{mobile?:boolean}};
  return staffMobileDevice(nav.userAgent,nav.platform,nav.maxTouchPoints,nav.userAgentData?.mobile===true);
}
export async function mobileStaffPasskeyAvailable():Promise<boolean>{
  if(!canUseStaffPasskeys())return false;
  try{return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()}
  catch{return false}
}

export class StaffPasskeyFailure extends Error {
  constructor(readonly reason:'unavailable'|'not_staff'|'session_changed'|'cancelled'|'failed'){super(reason);this.name='StaffPasskeyFailure';}
}

export function passkeyFailureMessage(error:unknown):string {
  switch(error instanceof StaffPasskeyFailure?error.reason:'failed'){
    case 'unavailable':return 'Mobile passkey sign-in is not available here. Use your password and authenticator.';
    case 'not_staff':return 'That passkey does not belong to an active staff account. Use your invited work account.';
    case 'session_changed':return 'Your session changed. Sign in again with your password and authenticator before retrying.';
    case 'cancelled':return 'Passkey action cancelled. You can continue with your password and authenticator.';
    default:return 'Passkey action did not complete. Your password and authenticator remain available.';
  }
}

async function isolatedAuth():Promise<GoTrueClient>{
  if(!canManageStaffPasskeys())throw new StaffPasskeyFailure('unavailable');
  const {GoTrueClient}=await import('staff-passkey-auth');
  // A separate, memory-only SDK avoids upgrading or reconfiguring the shared legacy auth client.
  return new GoTrueClient({url:project+'/auth/v1',headers:{apikey:anonKey,Authorization:'Bearer '+anonKey},
    storageKey:'dairiq-staff-passkey-ephemeral-'+crypto.randomUUID(),persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,
    experimental:{passkey:true}});
}

async function staffRpcWithToken(name:'get_my_account_workspace'|'get_my_staff_workspace',token:string):Promise<unknown>{
  const response=await fetch(project+'/rest/v1/rpc/'+name,{
    method:'POST',cache:'no-store',headers:{apikey:anonKey,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:'{}',
  });
  if(!response.ok)throw new StaffPasskeyFailure('failed');
  return response.json();
}

export async function signInWithStaffPasskey(signal:AbortSignal,stillHere:()=>boolean):Promise<void>{
  if(!await mobileStaffPasskeyAvailable())throw new StaffPasskeyFailure('unavailable');
  const prior=await supabase.auth.getSession();
  if(prior.error||prior.data.session||!stillHere())throw new StaffPasskeyFailure('session_changed');
  const client=await isolatedAuth();
  let issued=false,adopted=false;
  try{
    const result=await client.signInWithPasskey({options:{signal}});
    const session=result.data?.session;
    if(session)issued=true;
    if(signal.aborted)throw new StaffPasskeyFailure('cancelled');
    if(result.error||!session||!result.data?.user)throw new StaffPasskeyFailure('failed');
    const [account,staff]=await Promise.all([
      staffRpcWithToken('get_my_account_workspace',session.access_token),
      staffRpcWithToken('get_my_staff_workspace',session.access_token),
    ]);
    if(!staffPasskeyWorkspaceEligible(account,staff))throw new StaffPasskeyFailure('not_staff');
    const current=await supabase.auth.getSession();
    if(current.error||current.data.session||signal.aborted||!stillHere())throw new StaffPasskeyFailure('session_changed');
    // Only the provider-issued session is transferred; no local MFA/role flags or synthetic AAL.
    const established=await supabase.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token});
    if(established.error||established.data.user?.id!==session.user.id||!established.data.session)throw new StaffPasskeyFailure('failed');
    adopted=true;
  }finally{
    // An unaccepted newly issued session is revoked only on the isolated client, never on a shared existing login.
    if(issued&&!adopted)try{await client.signOut({scope:'local'});}catch{}
    await client.dispose().catch(()=>undefined);
  }
}

async function ownVerifiedClient<T>(staffCode:string,action:(client:GoTrueClient)=>Promise<T>,signal?:AbortSignal):Promise<T>{
  if(!canUseStaffPasskeys())throw new StaffPasskeyFailure('unavailable');
  const initial=await supabase.auth.getSession();
  const session=initial.data.session;
  const identity=staffSessionIdentity(session);
  if(initial.error||!session||!identity||!session.expires_at||session.expires_at<=Date.now()/1000+120||signal?.aborted)throw new StaffPasskeyFailure('session_changed');
  // Verify the exact bearer that will be used for the isolated SDK; never refresh shared tokens here.
  const workspace=await staffRpcWithToken('get_my_staff_workspace',session.access_token);
  if(!verifiedStaffPasskeyManagement(workspace,staffCode))throw new StaffPasskeyFailure('session_changed');
  const before=await supabase.auth.getSession();
  if(before.error||staffSessionIdentity(before.data.session)!==identity||signal?.aborted)throw new StaffPasskeyFailure('session_changed');
  const client=await isolatedAuth();
  try{
    const established=await client.setSession({access_token:session.access_token,refresh_token:session.refresh_token});
    if(established.error||established.data.user?.id!==session.user.id||established.data.session?.access_token!==session.access_token)throw new StaffPasskeyFailure('session_changed');
    const fresh=await supabase.auth.getSession();
    if(fresh.error||staffSessionIdentity(fresh.data.session)!==identity||signal?.aborted)throw new StaffPasskeyFailure('session_changed');
    const result=await action(client);
    const after=await supabase.auth.getSession();
    if(after.error||staffSessionIdentity(after.data.session)!==identity||signal?.aborted)throw new StaffPasskeyFailure('session_changed');
    return result;
  }finally{
    // Do not sign out here: these tokens represent the current verified shared session.
    await client.dispose().catch(()=>undefined);
  }
}
export async function listMyStaffPasskeys(staffCode:string):Promise<StaffPasskeyItem[]>{
  return ownVerifiedClient(staffCode,async client=>{
    const r=await client.passkey.list();
    if(r.error||!r.data)throw new StaffPasskeyFailure('failed');
    return r.data.map(({id,friendly_name,created_at,last_used_at})=>({id,friendly_name,created_at,last_used_at}));
  });
}
export async function registerMyStaffPasskey(staffCode:string,signal:AbortSignal):Promise<void>{
  if(!await mobileStaffPasskeyAvailable())throw new StaffPasskeyFailure('unavailable');
  return ownVerifiedClient(staffCode,async client=>{
    const r=await client.registerPasskey({options:{signal}});
    if(signal.aborted)throw new StaffPasskeyFailure('cancelled');
    if(r.error||!r.data)throw new StaffPasskeyFailure('failed');
  },signal);
}
export async function deleteMyStaffPasskey(staffCode:string,id:string):Promise<void>{
  return ownVerifiedClient(staffCode,async client=>{
    const r=await client.passkey.delete({passkeyId:id});
    if(r.error)throw new StaffPasskeyFailure('failed');
  });
}
