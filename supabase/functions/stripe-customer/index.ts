import { createClient } from "npm:@supabase/supabase-js@2.58.0";
import Stripe from "npm:stripe@17.3.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

async function getOrCreateCustomer(
  stripe: Stripe,
  supabase: ReturnType<typeof createClient>,
  orgId: string,
  userEmail: string,
  orgName: string,
): Promise<Stripe.Customer> {
  const { data: org } = await supabase
    .from("organisations")
    .select("stripe_customer_id, name")
    .eq("id", orgId)
    .maybeSingle();

  if (org?.stripe_customer_id) {
    const customer = await stripe.customers.retrieve(org.stripe_customer_id);
    if (customer && !("deleted" in customer)) {
      return customer as Stripe.Customer;
    }
  }

  const customer = await stripe.customers.create({
    email: userEmail,
    name: orgName || org?.name || "DairiQ Customer",
    metadata: { org_id: orgId },
  });

  await supabase
    .from("organisations")
    .update({ stripe_customer_id: customer.id })
    .eq("id", orgId);

  return customer;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  const stripeSecret = Deno.env.get("STRIPE_SECRET_KEY");
  if (!stripeSecret) {
    return new Response(
      JSON.stringify({ error: "Card payments are not configured. Please contact support." }),
      { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  const stripe = new Stripe(stripeSecret);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return new Response(
        JSON.stringify({ error: "Authentication required" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );

    const { data: { user }, error: userErr } = await userClient.auth.getUser();
    if (userErr || !user) {
      return new Response(
        JSON.stringify({ error: "Invalid or expired session" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const url = new URL(req.url);
    const action = url.searchParams.get("action") || "get_cards";
    const body = req.method === "POST" ? await req.json() : {};
    const orgId = body.orgId || url.searchParams.get("orgId");

    if (!orgId) {
      return new Response(
        JSON.stringify({ error: "Missing orgId" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Verify org membership
    const { data: membership } = await userClient
      .from("org_memberships")
      .select("role, status")
      .eq("org_id", orgId)
      .eq("user_id", user.id)
      .eq("status", "ACTIVE")
      .maybeSingle();

    if (!membership) {
      return new Response(
        JSON.stringify({ error: "You do not have access to this organisation" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const { data: org } = await supabase
      .from("organisations")
      .select("name")
      .eq("id", orgId)
      .maybeSingle();

    const customer = await getOrCreateCustomer(stripe, supabase, orgId, user.email || "", org?.name || "");

    switch (action) {
      case "get_cards": {
        const paymentMethods = await stripe.paymentMethods.list({
          customer: customer.id,
          type: "card",
        });

        const cards = paymentMethods.data.map((pm) => ({
          id: pm.id,
          brand: pm.card?.brand || "unknown",
          last4: pm.card?.last4 || "****",
          expMonth: pm.card?.exp_month || 0,
          expYear: pm.card?.exp_year || 0,
          isDefault: pm.metadata?.is_default === "true",
        }));

        return new Response(
          JSON.stringify({ cards }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }

      case "add_card": {
        const rawSiteUrl = Deno.env.get("SITE_URL") || "https://dairiq.com";
        const siteUrl = rawSiteUrl.startsWith("http") ? rawSiteUrl : `https://${rawSiteUrl}`;

        const session = await stripe.checkout.sessions.create({
          mode: "setup",
          customer: customer.id,
          payment_method_collection: "always",
          billing_address_collection: "auto",
          phone_number_collection: { enabled: false },
          automatic_tax: { enabled: false },
          metadata: {
            org_id: orgId,
            user_id: user.id,
            action: "add_card",
          },
          success_url: `${siteUrl}/app/settings?card_added=success&session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${siteUrl}/app/settings?card_added=cancelled`,
        });

        return new Response(
          JSON.stringify({ url: session.url }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }

      case "remove_card": {
        const { paymentMethodId } = body;
        if (!paymentMethodId) {
          return new Response(
            JSON.stringify({ error: "Missing paymentMethodId" }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }

        await stripe.paymentMethods.detach(paymentMethodId);

        return new Response(
          JSON.stringify({ success: true }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }

      case "set_default_card": {
        const { paymentMethodId } = body;
        if (!paymentMethodId) {
          return new Response(
            JSON.stringify({ error: "Missing paymentMethodId" }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }

        // Remove is_default from all existing cards
        const existing = await stripe.paymentMethods.list({
          customer: customer.id,
          type: "card",
        });
        for (const pm of existing.data) {
          if (pm.metadata?.is_default === "true") {
            await stripe.paymentMethods.update(pm.id, {
              metadata: { is_default: "false" },
            });
          }
        }

        // Set new default
        await stripe.paymentMethods.update(paymentMethodId, {
          metadata: { is_default: "true" },
        });

        return new Response(
          JSON.stringify({ success: true }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }

      default:
        return new Response(
          JSON.stringify({ error: "Unknown action" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
    }
  } catch (err) {
    console.error("[stripe-customer] Error:", err.message);
    return new Response(
      JSON.stringify({ error: "An unexpected error occurred. Please try again." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
