import { createClient } from "npm:@supabase/supabase-js@2.58.0";
import { reconcileSubscriptionAttempt, checking } from "../_shared/paystack-switch-recovery.ts";
const corsHeaders = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type, Authorization, X-Client-Info, Apikey"};
function json(body:unknown,status=200){return new Response(JSON.stringify(body),{status,headers:{...corsHeaders,"Content-Type":"application/json"}});}
Deno.serve(async(req:Request)=>{
  if(req.method==="OPTIONS")return new Response(null,{headers:corsHeaders});
  if(req.method!=="POST")return json({error:"Method not allowed"},405);
  try {
    const authHeader=req.headers.get("Authorization");
    if(!authHeader?.startsWith("Bearer "))return json({error:"Authentication required"},401);
    const body=await req.json();
    const reference=typeof body?.reference==="string"?body.reference.trim():"";
    const paymentId=body?.paymentId;
    if(!reference)return json({error:"Missing payment reference"},400);
    const url=Deno.env.get("SUPABASE_URL"), anonKey=Deno.env.get("SUPABASE_ANON_KEY"), serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const secret=Deno.env.get("PAYSTACK_SECRET_KEY");
    if(!url||!anonKey||!serviceKey||!secret)return json({...checking(),status:"PENDING"},503);
    const userClient=createClient(url,anonKey,{global:{headers:{Authorization:authHeader}}});
    const {data:{user},error:userErr}=await userClient.auth.getUser();
    if(userErr||!user)return json({error:"Invalid session"},401);
    const admin=createClient(url,serviceKey);
    const {data:attempt,error}=await admin.from("payments")
      .select("id,org_id,plan_id,billing_cycle,user_id,amount,currency,status,paystack_reference,failure_reason")
      .eq("provider","paystack").eq("paystack_reference",reference).maybeSingle();
    if(error)return json(checking(),503);
    if(!attempt||(paymentId&&attempt.id!==paymentId))return json({error:"Payment not found"},404);
    if(attempt.user_id!==user.id){
      const {data:membership,error:membershipError}=await userClient.from("org_memberships").select("user_id").eq("org_id",attempt.org_id).eq("user_id",user.id).eq("status","ACTIVE").maybeSingle();
      if(membershipError)return json({...checking(),status:"PENDING"},503);
      if(!membership)return json({error:"Payment not found"},404);
    }
    const result=await reconcileSubscriptionAttempt(admin,attempt,secret);
    return json({...result,status:result.status==="READY"?"FAILED":result.status==="PREVIOUS_PAYMENT_CHECKING"?"PENDING":result.status,reference});
  } catch {return json({...checking(),status:"PENDING"},503);}
});
