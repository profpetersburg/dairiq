import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...corsHeaders,"Content-Type":"application/json"}});

Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:corsHeaders});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const authorization=req.headers.get("Authorization")??"";
 if(!authorization.startsWith("Bearer "))return json({error:"Authentication required"},401);
 try{
  const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!anon||!service)return json({error:"Notification worker is not configured"},503);
  const userClient=createClient(url,anon,{global:{headers:{Authorization:authorization}}});
  const {data:{user},error:userError}=await userClient.auth.getUser();
  if(userError||!user)return json({error:"Invalid or expired session"},401);
  const {caseId}=await req.json();
  if(typeof caseId!=="string"||!caseId)return json({error:"Refund case ID is required"},400);
  const admin=createClient(url,service);
  const {data:refundCase}=await admin.from("marketplace_refund_cases").select("id,buyer_user_id,supplier_id").eq("id",caseId).maybeSingle();
  if(!refundCase)return json({error:"Refund case not found"},404);
  const {data:supplierId}=await userClient.rpc("current_supplier_id");
  const {data:platformUser}=await admin.from("platform_users").select("platform_role").eq("user_id",user.id).maybeSingle();
  const isPlatformAdmin=Boolean(platformUser&&["SUPER_ADMIN","SYSTEM_ADMIN","PLATFORM_SUPPORT","PLATFORM_BILLING","PLATFORM_OPERATIONS","PLATFORM_ANALYST"].includes(platformUser.platform_role));
  if(refundCase.buyer_user_id!==user.id&&refundCase.supplier_id!==supplierId&&!isPlatformAdmin)return json({error:"You are not a participant in this refund case"},403);

  const response=await fetch(`${url}/functions/v1/marketplace-notifications`,{
   method:"POST",headers:{Authorization:`Bearer ${service}`,"Content-Type":"application/json"},
   body:JSON.stringify({source:"marketplace-refund",case_id:caseId})
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok)return json({error:result?.error||"Could not dispatch refund notifications"},502);
  return json({ok:true,...result});
 }catch(error){
  console.error("[marketplace-refund-notify] unexpected error",(error as Error).message);
  return json({error:"Unexpected notification dispatch error"},500);
 }
});
