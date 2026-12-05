import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function serviceClient() {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
}
function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}
function emailHtml(subject: string, body: string) {
  return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto">
    <div style="background:#0d4a36;color:white;padding:20px"><h1>DairiQ</h1></div>
    <div style="padding:24px;border:1px solid #e5e7eb">
      <h2>${escapeHtml(subject)}</h2><p>${escapeHtml(body)}</p>
      <p style="color:#9ca3af;font-size:12px">Sent by DairiQ. Open your workspace to review this notification.</p>
    </div></div>`;
}
type Row = { id:string; channel:"IN_APP"|"EMAIL"|"SMS"; subject:string; body:string; user_id:string|null; attempts:number; dedupe_key:string };
async function deliverEmail(db: ReturnType<typeof serviceClient>, row: Row) {
  const apiKey=Deno.env.get("RESEND_API_KEY");
  if(!apiKey) return {ok:false,error:"Email provider not configured"};
  if(!row.user_id) return {ok:false,error:"No user_id for email recipient"};
  const {data:user}=await db.auth.admin.getUserById(row.user_id);
  if(!user?.user?.email) return {ok:false,error:"No email address on file"};
  const {data:settings}=await db.from("site_settings").select("from_email").eq("id",1).maybeSingle();
  const from=settings?.from_email || "noreply@dairiq.com";
  const response=await fetch("https://api.resend.com/emails",{
    method:"POST",
    headers:{Authorization:`Bearer ${apiKey}`,"Content-Type":"application/json","Idempotency-Key":(row.dedupe_key||row.id).slice(0,256)},
    body:JSON.stringify({from:`DairiQ <${from}>`,to:[user.user.email],subject:row.subject||"DairiQ notification",html:emailHtml(row.subject||"DairiQ notification",row.body)})
  });
  if(!response.ok){await response.text();return {ok:false,error:"Email provider rejected the message"};}
  const data=await response.json();return {ok:true,ref:data.id};
}
async function deliverSms(db: ReturnType<typeof serviceClient>, row: Row) {
  const sid=Deno.env.get("TWILIO_ACCOUNT_SID"), token=Deno.env.get("TWILIO_AUTH_TOKEN"), from=Deno.env.get("TWILIO_PHONE_NUMBER");
  if(!sid||!token||!from)return {ok:false,error:"SMS provider not configured"};
  if(!row.user_id)return {ok:false,error:"No user_id for SMS recipient"};
  const {data:settings}=await db.from("user_2fa_settings").select("two_factor_phone").eq("user_id",row.user_id).maybeSingle();
  const phone=settings?.two_factor_phone;
  if(!phone)return {ok:false,error:"No phone number on file"};
  const normalized=phone.replace(/\\s/g,"").replace(/[-()]/g,"");
  const to=normalized.startsWith("+")?normalized:normalized.startsWith("0")?"+254"+normalized.slice(1):"+"+normalized;
  const form=new URLSearchParams();form.append("From",from);form.append("To",to);form.append("Body",row.body.slice(0,1600));
  const response=await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,{
    method:"POST",headers:{Authorization:"Basic "+btoa(`${sid}:${token}`),"Content-Type":"application/x-www-form-urlencoded"},body:form.toString()
  });
  if(!response.ok){await response.text();return {ok:false,error:"SMS provider rejected the message"};}
  const data=await response.json();return {ok:true,ref:data.sid};
}
Deno.serve(async(req:Request)=>{
  if(req.method==="OPTIONS")return new Response(null,{status:200,headers:corsHeaders});
  if(req.method!=="POST")return new Response(JSON.stringify({error:"Method not allowed"}),{status:405,headers:{...corsHeaders,"Content-Type":"application/json"}});
  const token=(req.headers.get("Authorization")??"").replace(/^Bearer\\s+/i,"");
  if(!token)return new Response(JSON.stringify({error:"Not authorized"}),{status:401,headers:{...corsHeaders,"Content-Type":"application/json"}});
  try{
    const db=serviceClient();
    const {data:authorized,error:authError}=await db.rpc("verify_vet_notification_worker_token",{p_token:token});
    if(authError||authorized!==true)return new Response(JSON.stringify({error:"Not authorized"}),{status:401,headers:{...corsHeaders,"Content-Type":"application/json"}});
    const body=await req.clone().json().catch(()=>({}));
    if(body?.action==="health"){
      const {data:settings}=await db.from("site_settings").select("from_email").eq("id",1).maybeSingle();
      return new Response(JSON.stringify({ok:true,dispatcher:"ready",emailProviderConfigured:Boolean(Deno.env.get("RESEND_API_KEY")),senderConfigured:Boolean(settings?.from_email)}),{headers:{...corsHeaders,"Content-Type":"application/json"}});
    }
    const now=new Date().toISOString(), stale=new Date(Date.now()-10*60_000).toISOString();
    await db.from("subscription_notifications").update({status:"PENDING",claimed_at:null})
      .eq("status","PROCESSING").lt("claimed_at",stale);
    const {data:rows,error}=await db.from("subscription_notifications")
      .select("id,channel,subject,body,user_id,attempts,dedupe_key")
      .eq("status","PENDING").or(`scheduled_for.is.null,scheduled_for.lte.${now}`)
      .order("created_at",{ascending:true}).limit(50);
    if(error)return new Response(JSON.stringify({error:"Could not read notification queue"}),{status:500,headers:{...corsHeaders,"Content-Type":"application/json"}});
    let sent=0,skipped=0,failed=0,deferred=0;
    for(const item of (rows??[]) as Row[]){
      const {data:claim,error:claimError}=await db.from("subscription_notifications")
        .update({status:"PROCESSING",claimed_at:new Date().toISOString()})
        .eq("id",item.id).eq("status","PENDING").select("id").maybeSingle();
      if(claimError||!claim)continue;
      let result:{ok:boolean;ref?:string;error?:string};
      if(item.channel==="IN_APP")result={ok:true};
      else if(item.channel==="EMAIL")result=await deliverEmail(db,item);
      else if(item.channel==="SMS")result=await deliverSms(db,item);
      else result={ok:false,error:"Unknown channel"};
      const next=(item.attempts??0)+1, notConfigured=/not configured/.test(result.error??"");
      const missingRecipient=/No email address|No user_id|No phone number/.test(result.error??"");
      const retryable=!result.ok&&!missingRecipient&&(notConfigured||next<5);
      const minutes=notConfigured?30:Math.min(60,5*2**Math.max(0,next-1));
      const update={
        status:result.ok?"SENT":missingRecipient?"SKIPPED":retryable?"PENDING":"FAILED",
        attempts:notConfigured?(item.attempts??0):next,
        sent_at:result.ok?new Date().toISOString():null,
        last_error:result.ok?null:result.error,
        scheduled_for:retryable?new Date(Date.now()+minutes*60_000).toISOString():null,
        claimed_at:null
      };
      await db.from("subscription_notifications").update(update).eq("id",item.id).eq("status","PROCESSING");
      if(result.ok)sent++;else if(missingRecipient)skipped++;else if(notConfigured)deferred++;else failed++;
    }
    return new Response(JSON.stringify({claimed:rows?.length??0,sent,skipped,failed,deferred,veterinaryDispatcher:"not enabled: veterinary notification tables are absent from this database"}),{headers:{...corsHeaders,"Content-Type":"application/json"}});
  }catch(error){
    console.error("[subscription-notifications]",(error as Error).message);
    return new Response(JSON.stringify({error:"Internal error"}),{status:500,headers:{...corsHeaders,"Content-Type":"application/json"}});
  }
});
