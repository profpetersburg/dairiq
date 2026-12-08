import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function validCoordinate(lat: unknown, lng: unknown) {
  return typeof lat === "number" && Number.isFinite(lat) && lat >= -90 && lat <= 90
    && typeof lng === "number" && Number.isFinite(lng) && lng >= -180 && lng <= 180;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Authentication required" }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const mapsKey = Deno.env.get("GOOGLE_MAPS_API_KEY");
    if (!supabaseUrl || !anonKey || !serviceKey) return json({ error: "Route service is not configured correctly." }, 503);
    if (!mapsKey) return json({
      error: "Google Maps Routes is not configured in staging. Add GOOGLE_MAPS_API_KEY to the staging Supabase Edge Function secrets.",
      code: "ROUTES_API_NOT_CONFIGURED",
    }, 503);

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return json({ error: "Your session is invalid. Please sign in again." }, 401);

    const body = await req.json().catch(() => ({}));
    const supplierId = typeof body.supplierId === "string" ? body.supplierId : "";
    const zoneId = typeof body.zoneId === "string" ? body.zoneId : "";
    const destinationLat = body.destinationLat;
    const destinationLng = body.destinationLng;
    if (!supplierId || !zoneId || !validCoordinate(destinationLat, destinationLng)) {
      return json({ error: "Select a delivery zone and capture a valid delivery location." }, 400);
    }

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const [{ data: supplier, error: supplierError }, { data: zone, error: zoneError }] = await Promise.all([
      admin.from("suppliers")
        .select("id,status,marketplace_delivery_enabled,location_lat,location_lng")
        .eq("id", supplierId)
        .maybeSingle(),
      admin.from("supplier_delivery_zones")
        .select("id,supplier_id,is_active")
        .eq("id", zoneId)
        .maybeSingle(),
    ]);

    if (supplierError || !supplier || supplier.status !== "APPROVED" || supplier.marketplace_delivery_enabled !== true) {
      return json({ error: "This supplier is not currently approved for marketplace orders." }, 404);
    }
    if (zoneError || !zone || zone.supplier_id !== supplierId || !zone.is_active) {
      return json({ error: "Choose an active delivery zone for this supplier." }, 400);
    }
    if (!validCoordinate(supplier.location_lat, supplier.location_lng)) {
      return json({
        error: "The supplier has not saved its pickup GPS location yet. The supplier must capture its business location in Supplier Onboarding.",
        code: "SUPPLIER_LOCATION_MISSING",
      }, 422);
    }

    const routeResponse = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": mapsKey,
        "X-Goog-FieldMask": "routes.distanceMeters,routes.duration",
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: supplier.location_lat, longitude: supplier.location_lng } } },
        destination: { location: { latLng: { latitude: destinationLat, longitude: destinationLng } } },
        travelMode: "DRIVE",
        routingPreference: "TRAFFIC_AWARE",
        computeAlternativeRoutes: false,
        languageCode: "en-KE",
        units: "METRIC",
      }),
      signal: AbortSignal.timeout(15000),
    });

    const routePayload = await routeResponse.json().catch(() => ({}));
    if (!routeResponse.ok) {
      return json({
        error: "The road route could not be calculated. Check the Google Maps Routes API key and billing/API restrictions.",
        providerStatus: routeResponse.status,
      }, 502);
    }
    const route = Array.isArray(routePayload?.routes) ? routePayload.routes[0] : null;
    const distanceMeters = Number(route?.distanceMeters);
    if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) {
      return json({ error: "No drivable road route was found for this location." }, 422);
    }

    const roadDistanceKm = Math.round((distanceMeters / 1000) * 100) / 100;
    if (roadDistanceKm > 1000) return json({ error: "This delivery route is over the 1,000 km marketplace limit." }, 422);
    const durationText = typeof route?.duration === "string" ? route.duration : "";
    const durationSeconds = durationText.endsWith("s") ? Math.round(Number(durationText.slice(0, -1))) : null;
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    const { data: quote, error: quoteError } = await admin
      .from("marketplace_route_quotes")
      .insert({
        buyer_user_id: user.id,
        supplier_id: supplierId,
        delivery_zone_id: null,
        origin_lat: supplier.location_lat,
        origin_lng: supplier.location_lng,
        destination_lat: destinationLat,
        destination_lng: destinationLng,
        road_distance_km: roadDistanceKm,
        duration_seconds: Number.isFinite(durationSeconds) ? durationSeconds : null,
        expires_at: expiresAt,
      })
      .select("id,road_distance_km,duration_seconds,expires_at")
      .single();

    if (quoteError || !quote) return json({ error: "Could not save the delivery quote. Please try again." }, 500);

    return json({
      routeQuoteId: quote.id,
      roadDistanceKm: Number(quote.road_distance_km),
      durationSeconds: quote.duration_seconds,
      expiresAt: quote.expires_at,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected route calculation error";
    return json({ error: message.includes("timed out") ? "Route calculation timed out. Please try again." : "Could not calculate the delivery route. Please try again." }, 500);
  }
});
