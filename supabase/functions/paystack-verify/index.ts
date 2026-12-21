import { createClient } from "npm:@supabase/supabase-js@2.58.0";
import { reconcileSubscriptionAttempt, checking } from "../_shared/paystack-switch-recovery.ts";
const corsHeaders = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type, Authorization, X-Client-Info, Apikey"};
function json(body:unknown,status=200){return new Response(JSON.stringify(body),{status,headers:{...corsHeaders,"Content-Type":"application/json"}});}
Deno.serve(async(req:Request)=>{
  if(req.method==="OPTIONS")return new Response(null,{headers:corsHeaders});
  try {
    const authHeader=req.headers.get("Authorization");
    if(!authHeader?.startsWith("Bearer "))return json({error:"Authentication required"},401);
    const {reference,paymentId}=await req.json();
    if(typeof reference!=="string"||!reference)return json({error:"Missing payment reference"},400);
    const userClient=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_ANON_KEY")!,{global:{headers:{Authorization:authHeader}}});
    const {data:{user},error:userErr}=await userClient.auth.getUser();
    if(userErr||!user)return json({error:"Invalid session"},401);
    const admin=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const {data:attempt,error}=await admin.from("payments")
      .select("id,org_id,plan_id,billing_cycle,user_id,amount,currency,status,paystack_reference,failure_reason")
      .eq("provider","paystack").eq("paystack_reference",reference).maybeSingle();
    if(error)return json(checking(),503);
    if(!attempt||(paymentId&&attempt.id!==paymentId))return json({error:"Payment not found"},404);
    const {data:membership}=await userClient.from("org_memberships").select("role").eq("org_id",attempt.org_id).eq("user_id",user.id).eq("status","ACTIVE").maybeSingle();
    if(!membership)return json({error:"Payment not found"},404);
    const result=await reconcileSubscriptionAttempt(admin,attempt,Deno.env.get("PAYSTACK_SECRET_KEY"));
    return json({...result,status:result.status==="READY"?"FAILED":result.status==="PREVIOUS_PAYMENT_CHECKING"?"PENDING":result.status,reference});
  } catch {return json({...checking(),status:"PENDING"},503);}
});
