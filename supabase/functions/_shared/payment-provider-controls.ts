import type { SupabaseClient } from "npm:@supabase/supabase-js@2.58.0";
export type CollectionProvider = "mpesa" | "paystack";
export type CollectionProviderBlock = { status: number; body: { error: string; code: string } };

// Fail closed if the central setting cannot be read. Never call this for
// verification, refunds, transfers, or callbacks for already-started payments.
export async function collectionProviderBlock(
  admin: SupabaseClient, provider: CollectionProvider,
): Promise<CollectionProviderBlock | null> {
  try {
    const { data, error } = await admin.from("platform_payment_provider_settings")
      .select("mpesa_enabled,paystack_enabled").eq("id", true).single();
    if (!error && typeof data?.mpesa_enabled === "boolean" && typeof data?.paystack_enabled === "boolean" &&
        (data.mpesa_enabled || data.paystack_enabled)) {
      if (provider === "mpesa" ? data.mpesa_enabled : data.paystack_enabled) return null;
      return { status: 409, body: {
        code: "PAYMENT_PROVIDER_DISABLED",
        error: provider === "mpesa" ? "Direct M-Pesa payments are temporarily unavailable. Choose an available payment method." :
          "Paystack payments are temporarily unavailable. Choose an available payment method.",
      } };
    }
  } catch { /* configuration read failed */ }
  return { status: 503, body: { code: "PAYMENT_PROVIDER_UNAVAILABLE", error: "Payment methods cannot be checked right now. Please retry before paying." } };
}
