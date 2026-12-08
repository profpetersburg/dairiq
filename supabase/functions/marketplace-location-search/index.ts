import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders });

  try {
    const apiKey = Deno.env.get("GOOGLE_MAPS_API_KEY");
    if (!apiKey) return Response.json({ error: "Location search is not configured. Add GOOGLE_MAPS_API_KEY to staging Edge Function secrets." }, { status: 503, headers: corsHeaders });

    const body = await req.json();
    if (body.action === "autocomplete") {
      const input = String(body.input ?? "").trim();
      if (input.length < 3 || input.length > 200) return Response.json({ suggestions: [] }, { headers: corsHeaders });
      const response = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": "suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat.mainText.text,suggestions.placePrediction.structuredFormat.secondaryText.text" },
        body: JSON.stringify({ input }),
      });
      const result = await response.json();
      if (!response.ok) {
        console.error("Google Places autocomplete failed", response.status, result);
        return Response.json({ error: "Google location search could not complete. Check that Places API (New) is enabled for the staging key." }, { status: 502, headers: corsHeaders });
      }
      const suggestions = (result.suggestions ?? []).flatMap((item: any) => {
        const prediction = item.placePrediction;
        if (!prediction?.placeId) return [];
        return [{
          placeId: prediction.placeId,
          text: prediction.text?.text ?? "",
          mainText: prediction.structuredFormat?.mainText?.text ?? prediction.text?.text ?? "",
          secondaryText: prediction.structuredFormat?.secondaryText?.text ?? "",
        }];
      });
      return Response.json({ suggestions }, { headers: corsHeaders });
    }

    if (body.action === "details") {
      const placeId = String(body.placeId ?? "").trim();
      if (!placeId || placeId.length > 300) return Response.json({ error: "A valid place selection is required." }, { status: 400, headers: corsHeaders });
      const response = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?fields=id,formattedAddress,location`, {
        headers: { "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": "id,formattedAddress,location" },
      });
      const result = await response.json();
      if (!response.ok || !result.location || !result.formattedAddress) {
        console.error("Google Places details failed", response.status, result);
        return Response.json({ error: "Google could not resolve the selected place. Please choose another result." }, { status: 502, headers: corsHeaders });
      }
      return Response.json({ address: result.formattedAddress, location: result.location }, { headers: corsHeaders });
    }

    return Response.json({ error: "Unsupported location search action." }, { status: 400, headers: corsHeaders });
  } catch (error) {
    console.error("marketplace-location-search error", error);
    return Response.json({ error: "Location search failed. Please try again." }, { status: 500, headers: corsHeaders });
  }
});
