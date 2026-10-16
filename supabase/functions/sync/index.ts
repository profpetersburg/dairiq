import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

    // Extract the user's JWT from the Authorization header
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: "Authentication required" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Create a client that uses the user's JWT — this enforces RLS
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    // Verify the session is valid
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) {
      return new Response(
        JSON.stringify({ error: "Invalid or expired session" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const body = await req.json();
    const { device_id, last_sync_timestamp, changes } = body;

    if (!device_id) {
      return new Response(
        JSON.stringify({ error: "device_id is required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const accepted_changes: any[] = [];
    const conflicts: any[] = [];
    const errors: any[] = [];

    // Process incoming changes from the device
    if (changes && Array.isArray(changes)) {
      for (const change of changes) {
        const { entity, entity_id, operation, payload, idempotency_key, version } = change;

        // Check idempotency — has this been processed already?
        const { data: existing } = await userClient
          .from("sync_idempotency")
          .select("id, status, response")
          .eq("idempotency_key", idempotency_key)
          .maybeSingle();

        if (existing) {
          if (existing.status === "SUCCESS") {
            accepted_changes.push({ idempotency_key, status: "ALREADY_PROCESSED", response: existing.response });
          } else {
            errors.push({ idempotency_key, error: "Previously failed" });
          }
          continue;
        }

        try {
          let result;

          if (operation === "CREATE") {
            const { data, error } = await userClient
              .from(entity)
              .insert({ ...payload, version: 1, device_id })
              .select("*")
              .single();
            result = { data, error };
          } else if (operation === "UPDATE") {
            // Version check for conflict detection
            const { data: serverRecord } = await userClient
              .from(entity)
              .select("version, updated_at")
              .eq("id", entity_id)
              .maybeSingle();

            if (serverRecord && serverRecord.version > (version || 0)) {
              conflicts.push({
                entity,
                entity_id,
                local_version: version || 0,
                server_version: serverRecord.version,
                server_record: serverRecord,
              });
              // Record the conflict in idempotency table
              await userClient.from("sync_idempotency").insert({
                idempotency_key,
                entity,
                entity_id,
                status: "FAILED",
                response: { error: "Conflict — server has newer version" },
              });
              continue;
            }

            const { data, error } = await userClient
              .from(entity)
              .update({ ...payload, version: (version || 0) + 1, device_id, updated_at: new Date().toISOString() })
              .eq("id", entity_id)
              .select("*")
              .single();
            result = { data, error };
          } else if (operation === "DELETE") {
            const { error } = await userClient
              .from(entity)
              .delete()
              .eq("id", entity_id);
            result = { data: null, error };
          } else {
            errors.push({ idempotency_key, error: `Unknown operation: ${operation}` });
            continue;
          }

          if (result.error) {
            errors.push({ idempotency_key, error: result.error.message });
            await userClient.from("sync_idempotency").insert({
              idempotency_key,
              entity,
              entity_id,
              status: "FAILED",
              response: { error: result.error.message },
            });
          } else {
            accepted_changes.push({ idempotency_key, status: "ACCEPTED", response: result.data });
            await userClient.from("sync_idempotency").insert({
              idempotency_key,
              entity,
              entity_id,
              status: "SUCCESS",
              response: result.data,
            });
          }
        } catch (err: any) {
          errors.push({ idempotency_key, error: String(err?.message || err) });
        }
      }
    }

    // Pull server changes since last_sync_timestamp
    const server_changes: Record<string, any[]> = {};
    const entities = ["animals", "milk_records", "health_events", "breeding_events", "farm_tasks", "feed_inventory"];

    for (const entity of entities) {
      let query = userClient.from(entity).select("*");
      if (last_sync_timestamp) {
        query = query.gt("updated_at", last_sync_timestamp);
      } else {
        query = query.order("updated_at", { ascending: false }).limit(200);
      }
      const { data, error } = await query;
      if (!error && data && data.length > 0) {
        server_changes[entity] = data;
      }
    }

    const sync_timestamp = new Date().toISOString();

    return new Response(
      JSON.stringify({
        accepted_changes,
        server_changes,
        conflicts,
        errors,
        sync_timestamp,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    console.error("sync error:", err);
    return new Response(
      JSON.stringify({ error: "Internal error", detail: String(err) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
