import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Authentication required" }, 401);

    const url = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const callerClient = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: { user: caller }, error: authError } = await callerClient.auth.getUser();
    if (authError || !caller) return json({ error: "Invalid session" }, 401);

    const admin = createClient(url, serviceKey);
    const { data: platformUser, error: roleError } = await admin
      .from("platform_users").select("platform_role").eq("user_id", caller.id).maybeSingle();
    if (roleError || platformUser?.platform_role !== "SUPER_ADMIN") {
      return json({ error: "Only a super administrator can delete or deactivate accounts." }, 403);
    }

    const body = await req.json();
    const action = String(body.action || "");
    const reason = String(body.reason || "").trim().slice(0, 500) || "Super administrator action";

    if (action === "delete_organisation") {
      const orgId = String(body.organisation_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(orgId)) return json({ error: "A valid organisation is required." }, 400);
      const { data: org, error: orgError } = await admin.from("organisations")
        .select("id,name,owner_user_id,status").eq("id", orgId).maybeSingle();
      if (orgError || !org) return json({ error: "Organisation not found." }, 404);

      const { count: paymentCount, error: paymentError } = await admin.from("payments")
        .select("id", { count: "exact", head: true }).eq("org_id", orgId);
      if (paymentError) return json({ error: paymentError.message }, 500);
      if ((paymentCount || 0) > 0) {
        return json({
          error: "This organisation has payment history. Deletion is blocked to protect financial and audit records. Suspend the organisation instead.",
          payment_count: paymentCount,
        }, 409);
      }

      const { data: farmRows, error: farmError } = await admin.from("farms")
        .select("id", { count: "exact" }).eq("org_id", orgId);
      if (farmError) return json({ error: farmError.message }, 500);

      const { error: auditError } = await admin.from("platform_audit_log").insert({
        user_id: caller.id, action: "ORG_DELETED", entity_type: "organisation", entity_id: orgId,
        previous_value: { name: org.name, owner_user_id: org.owner_user_id, status: org.status, farms_preserved: farmRows?.length || 0 },
        reason,
      });
      if (auditError) return json({ error: "Could not write the audit record; deletion was not performed." }, 500);

      const { error: deleteError } = await admin.from("organisations").delete().eq("id", orgId);
      if (deleteError) return json({ error: deleteError.message }, 500);
      return json({ success: true, farms_preserved: farmRows?.length || 0 });
    }

    if (action === "deactivate_user" || action === "reactivate_user" || action === "delete_user") {
      const userId = String(body.user_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(userId)) return json({ error: "A valid user is required." }, 400);
      if (userId === caller.id) return json({ error: "You cannot deactivate or delete your own signed-in account." }, 400);

      const { data: targetResult, error: targetError } = await admin.auth.admin.getUserById(userId);
      if (targetError || !targetResult?.user) return json({ error: "User account not found." }, 404);
      const target = targetResult.user;
      const { data: targetPlatform } = await admin.from("platform_users")
        .select("platform_role").eq("user_id", userId).maybeSingle();
      if (targetPlatform?.platform_role === "SUPER_ADMIN") {
        return json({ error: "A super administrator account cannot be changed or deleted through this screen." }, 409);
      }

      if (action === "deactivate_user" || action === "reactivate_user") {
        const banDuration = action === "deactivate_user" ? "876000h" : "none";
        const { error: updateError } = await admin.auth.admin.updateUserById(userId, { ban_duration: banDuration });
        if (updateError) return json({ error: updateError.message }, 500);
        const auditAction = action === "deactivate_user" ? "USER_DEACTIVATED" : "USER_REACTIVATED";
        const { error: auditError } = await admin.from("platform_audit_log").insert({
          user_id: caller.id, action: auditAction, entity_type: "user", entity_id: userId,
          previous_value: { email: target.email, banned_until: target.banned_until },
          new_value: { email: target.email, active: action === "reactivate_user" },
          reason,
        });
        if (auditError) return json({ error: "Account status changed, but audit logging failed. Contact support." }, 500);
        return json({ success: true, action });
      }

      const { error: auditError } = await admin.from("platform_audit_log").insert({
        user_id: caller.id, action: "USER_DELETED", entity_type: "user", entity_id: userId,
        previous_value: {
          email: target.email, phone: target.phone, created_at: target.created_at,
          last_sign_in_at: target.last_sign_in_at, user_metadata: target.user_metadata,
        },
        reason,
      });
      if (auditError) return json({ error: "Could not write the audit record; deletion was not performed." }, 500);

      const { error: deleteError } = await admin.auth.admin.deleteUser(userId, false);
      if (deleteError) return json({ error: deleteError.message }, 500);
      return json({ success: true, action });
    }

    return json({ error: "Unsupported action." }, 400);
  } catch (error) {
    console.error("[platform-account-admin]", error);
    return json({ error: error instanceof Error ? error.message : "Unexpected server error" }, 500);
  }
});
