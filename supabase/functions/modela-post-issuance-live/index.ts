import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, idempotency-key", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });
const BASE = (Deno.env.get("MODELA_API_BASE_URL") || "https://www.modelainsurance.com/api/v1").replace(/\/+$/, "");
let cachedToken = "";
let tokenExpiry = 0;

async function getToken(): Promise<string> {
  if (cachedToken && Date.now() < tokenExpiry) return cachedToken;
  const username = Deno.env.get("MODELA_USERNAME") || "";
  const password = Deno.env.get("MODELA_PASSWORD") || "";
  if (!username || !password) throw new Error("Production Modela API credentials are not configured.");
  const response = await fetch(BASE + "/auth/token", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({username,password}) });
  const raw = await response.text();
  if (!response.ok) throw new Error("Modela authentication failed with HTTP " + response.status + ".");
  const data = JSON.parse(raw);
  const token = String(data.access || data.access_token || data.token || "");
  if (!token) throw new Error("Modela authentication response did not contain an access token.");
  cachedToken = token; tokenExpiry = Date.now() + 7 * 60 * 1000;
  return token;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null,{status:204,headers:cors});
  try {
    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) return json({error:"Authentication required"},401);
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const adminKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const userClient = createClient(supabaseUrl,anonKey,{global:{headers:{Authorization:authHeader}}});
    const admin = createClient(supabaseUrl,adminKey);
    const {data:{user},error:authError} = await userClient.auth.getUser();
    if (authError || !user) return json({error:"Invalid session"},401);

    const url = new URL(req.url);
    const segments = url.pathname.split("/").filter(Boolean);
    const action = segments.at(-1) || "";
    const body = req.method === "POST" ? await req.json().catch(()=>({})) as Record<string,unknown> : {};
    const applicationId = String(body.application_id || url.searchParams.get("application_id") || "");
    if (!applicationId) return json({error:"application_id is required"},400);
    const {data:visible,error:visibilityError} = await userClient.rpc("get_insurance_application",{p_application_id:applicationId});
    if (visibilityError || !visible || (Array.isArray(visible) && visible.length===0)) return json({error:"Application not found or access denied"},404);
    const {data:app,error:appError} = await admin.from("insurance_applications").select("id,modela_order_id,status,modela_status").eq("id",applicationId).maybeSingle();
    if (appError || !app?.modela_order_id) return json({error:"A submitted Modela order is required."},409);
    if (!["POLICY_ISSUED","ACTIVE","EXPIRED"].includes(String(app.status).toUpperCase()) &&
        !["issued","active","expired"].includes(String(app.modela_status).toLowerCase())) return json({error:"Servicing is available only after policy issuance."},409);

    const token = await getToken();
    const headers = new Headers({Authorization:"Bearer "+token,Accept:"application/json"});
    const endpoint = BASE + "/insurance/orders/" + encodeURIComponent(app.modela_order_id) + "/service-cases";
    if (action === "create-case") {
      const kind = String(body.kind || "");
      const summary = String(body.summary || "").trim();
      const partnerReference = String(body.partner_reference || "").trim() || "DAIRIQ-" + applicationId;
      const idempotencyKey = req.headers.get("Idempotency-Key") || String(body.idempotency_key || "");
      if (!["claim","cancellation","renewal","support"].includes(kind)) return json({error:"Unsupported servicing case kind."},400);
      if (summary.length < 10 || summary.length > 2000) return json({error:"Summary must be between 10 and 2,000 characters."},400);
      if (!idempotencyKey || idempotencyKey.length > 200) return json({error:"Idempotency-Key is required."},400);
      const response = await fetch(endpoint,{method:"POST",headers:new Headers([...headers,["Content-Type","application/json"],["Idempotency-Key",idempotencyKey]]),body:JSON.stringify({kind,partner_reference:partnerReference,summary})});
      const raw = await response.text();
      let result:Record<string,unknown> = {}; try {result=JSON.parse(raw);} catch {result={detail:raw.slice(0,1000)};}
      if (!response.ok) return json({error:"Modela could not register the servicing case.",status:response.status,detail:result},502);
      const caseId = String(result.id || result.case_id || "");
      if (!caseId) return json({error:"Modela accepted the request but returned no case ID.",accepted:true},502);
      const {error:saveError} = await admin.from("insurance_service_cases").upsert({
        application_id:applicationId,modela_case_id:caseId,kind,partner_reference:partnerReference,
        summary,status:String(result.status || "received"),insurer_reference:result.insurer_reference ? String(result.insurer_reference):null,
        provider_response:result,
      },{onConflict:"modela_case_id"});
      if (saveError) return json({error:"Modela accepted the case but DairiQ could not save its audit record.",accepted:true,case_id:caseId},500);
      return json({case:result});
    }
    if (action === "list-cases") {
      const response = await fetch(endpoint,{headers});
      const raw = await response.text();
      if (!response.ok) return json({error:"Could not retrieve servicing cases from Modela.",status:response.status,detail:raw.slice(0,800)},502);
      let result:Record<string,unknown> = {}; try {result=JSON.parse(raw);} catch {result={};}
      const rows = Array.isArray(result) ? result : (Array.isArray(result.service_cases)?result.service_cases:Array.isArray(result.results)?result.results:[]);
      for (const row of rows as Record<string,unknown>[]) {
        const id=String(row.id || row.case_id || ""); if (!id) continue;
        const kind=String(row.kind || "support");
        if (!["claim","cancellation","renewal","support"].includes(kind)) continue;
        const status=String(row.status || "received");
        if (!["received","reviewing","information_required","sent_to_insurer","closed"].includes(status)) continue;
        await admin.from("insurance_service_cases").upsert({
          application_id:applicationId,modela_case_id:id,kind,
          partner_reference:String(row.partner_reference || "DAIRIQ-"+applicationId),
          summary:String(row.summary || "Servicing case received from Modela"),status,
          insurer_reference:row.insurer_reference ? String(row.insurer_reference):null,provider_response:row,
        },{onConflict:"modela_case_id"});
      }
      const {data:cases,error} = await admin.from("insurance_service_cases").select("id,modela_case_id,kind,summary,status,insurer_reference,created_at,updated_at").eq("application_id",applicationId).order("created_at",{ascending:false});
      if (error) throw error;
      return json({cases:cases || []});
    }
    if (action === "sync-events") {
      const {data:events,error} = await admin.from("insurance_events").select("id,event_type,event_description,modela_status,event_data,occurred_at").eq("application_id",applicationId).order("occurred_at",{ascending:false});
      if (error) throw error;
      return json({events:events || []});
    }
    return json({error:"Unknown production servicing action."},404);
  } catch (error) {
    console.error("[modela-post-issuance-live]",(error as Error).message);
    return json({error:"Production servicing request failed.",detail:(error as Error).message},500);
  }
});
