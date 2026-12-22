import { createClient } from "npm:@supabase/supabase-js@2.58.0";
import { staffInviteOrigin, submitStaffInvite } from "./email.ts";
import type { PreparedInvite, Outcome } from "./email.ts";
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type":"application/json", "Cache-Control":"no-store",
};
const json=(status:string,responseStatus=200)=>new Response(JSON.stringify({status}),{status:responseStatus,headers});
Deno.serve(async (req:Request) => {
  if(req.method==="OPTIONS") return new Response(null,{headers});
  if(req.method!=="POST") return json("method_not_allowed",405);
  const auth=req.headers.get("Authorization");
  if(!auth?.startsWith("Bearer ")) return json("unauthorized",401);
  try{
    const {staff_id}=await req.json();
    if(typeof staff_id!=="string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(staff_id)) return json("invalid_request",400);
    const url=Deno.env.get("SUPABASE_URL")??"";
    const origin=staffInviteOrigin(url);
    if(!origin) return json("unavailable");
    const userClient=createClient(url,Deno.env.get("SUPABASE_ANON_KEY")!,{global:{headers:{Authorization:auth}},auth:{persistSession:false,autoRefreshToken:false}});
    // The RPC checks exact Super Admin role, a live same-user Auth session and native AAL2.
    const {data:user,error:authError}=await userClient.auth.getUser();
    if(authError||!user.user) return json("unauthorized",401);
    const {data,error}=await userClient.rpc("staff_admin_prepare_invitation_email",{p_staff_id:staff_id});
    if(error) return json(error.code==="42501"?"unauthorized":"unavailable",error.code==="42501"?403:200);
    if(data?.status!=="ready") return json(["unavailable","legacy","rate_limited"].includes(data?.status)?data.status:"unavailable");
    const invite=data as PreparedInvite;
    const service=createClient(url,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
    let outcome:Outcome={status:"unknown"};
    let responseStatus="unknown";
    try {
      const key=Deno.env.get("RESEND_API_KEY");
      if(!key){outcome={status:"failed"};responseStatus="not_configured";}
      else{
        const {data:settings,error:settingsError}=await service.from("site_settings").select("from_email").eq("id",1).maybeSingle();
        if(settingsError){outcome={status:"failed"};responseStatus="failed";}
        else{
          outcome=await submitStaffInvite(invite,origin,settings?.from_email||"noreply@dairiq.com",key);
          responseStatus=outcome.status;
        }
      }
    }catch{outcome={status:"unknown"};responseStatus="unknown";}
    const finish=await service.rpc("staff_finish_invitation_email",{p_attempt_id:invite.attempt_id,p_status:outcome.status,p_provider_id:outcome.status==="accepted"?outcome.ref:null});
    // Do not retry a possibly accepted message automatically if recording the provider outcome failed.
    if(finish.error||finish.data!==true)return json("unknown");
    return json(responseStatus);
  }catch{return json("unknown");}
});
