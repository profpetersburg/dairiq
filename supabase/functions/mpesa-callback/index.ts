import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

async function sendSms(phone: string, message: string, reference: string) {
  try {
    const smsUrl = `${Deno.env.get("SUPABASE_URL")}/functions/v1/send-sms`;
    await fetch(smsUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
      },
      body: JSON.stringify({ phone_number: phone, message, reference }),
    });
  } catch (e) {
    console.error("[mpesa-callback] SMS send failed:", e.message);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    // The shared secret is mandatory: this endpoint settles payments, so it must
    // fail closed when it is not configured rather than accept anonymous callbacks.
    const callbackSecret = Deno.env.get("MPESA_CALLBACK_SECRET");
    if (!callbackSecret) {
      console.error("[mpesa-callback] MPESA_CALLBACK_SECRET is not configured — refusing callback");
      return new Response(
        JSON.stringify({ error: "Callback verification is not configured" }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    {
      const providedSecret = req.headers.get("X-MPesa-Callback-Secret") ||
        new URL(req.url).searchParams.get("token");
      if (providedSecret !== callbackSecret) {
        console.error("[mpesa-callback] Unauthorized callback — secret mismatch");
        return new Response(
          JSON.stringify({ error: "Unauthorized" }),
          { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
    }

    const body = await req.json();
    const stkCallback = body?.Body?.stkCallback;
    if (!stkCallback) {
      console.error("[mpesa-callback] Invalid callback payload — no stkCallback");
      return new Response(
        JSON.stringify({ error: "Invalid callback payload" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const checkoutRequestId = stkCallback.CheckoutRequestID;
    const merchantRequestId = stkCallback.MerchantRequestID;
    const resultCode = stkCallback.ResultCode;
    const resultDesc = stkCallback.ResultDesc;

    console.log("[mpesa-callback] Received callback. CheckoutRequestID:", checkoutRequestId, "ResultCode:", resultCode);

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Veterinary invoice callbacks share the Daraja endpoint. Match the
    // opaque CheckoutRequestID stored on the pending veterinary transaction.
    const { data: vetPayment, error: vetLookupError } = await supabase
      .from("vet_payment_transactions")
      .select("id, invoice_id, provider_reference, amount, currency, status, provider_payload")
      .eq("provider", "MPESA")
      .filter("provider_payload->>checkout_request_id", "eq", String(checkoutRequestId))
      .maybeSingle();

    if (vetLookupError) throw vetLookupError;
    if (vetPayment) {
      if (vetPayment.status !== "PENDING") {
        return new Response(
          JSON.stringify({ message: "Veterinary payment already processed", status: vetPayment.status }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }

      const previousPayload = (vetPayment.provider_payload ?? {}) as Record<string, unknown>;
      if (resultCode === 0) {
        const items = stkCallback.CallbackMetadata?.Item || [];
        let receipt: string | null = null;
        let callbackAmount: number | null = null;
        let callbackPhone: string | null = null;
        for (const item of items) {
          if (item.Name === "MpesaReceiptNumber" && item.Value) receipt = String(item.Value);
          if (item.Name === "Amount" && item.Value !== undefined) callbackAmount = Number(item.Value);
          if (item.Name === "PhoneNumber" && item.Value) callbackPhone = String(item.Value);
        }

        if (!receipt || callbackAmount === null ||
            callbackAmount !== Number(vetPayment.amount) ||
            String(vetPayment.currency).toUpperCase() !== "KES") {
          await supabase.from("vet_payment_transactions").update({
            status: "FAILED",
            provider_payload: { ...previousPayload, callback: stkCallback, failure_reason: "M-Pesa amount, currency or receipt validation failed" },
          }).eq("id", vetPayment.id).eq("status", "PENDING");
          if (vetPayment.invoice_id) {
            await supabase.from("vet_consultation_invoices").update({ status: "ISSUED", updated_at: new Date().toISOString() })
              .eq("id", vetPayment.invoice_id).eq("status", "PENDING_PAYMENT");
          }
          return new Response(
            JSON.stringify({ error: "Veterinary M-Pesa payment validation failed" }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }

        const { data: duplicateReceipt, error: duplicateError } = await supabase
          .from("vet_payment_transactions")
          .select("id")
          .eq("provider", "MPESA")
          .eq("status", "SUCCEEDED")
          .filter("provider_payload->>mpesa_receipt_number", "eq", receipt)
          .neq("id", vetPayment.id)
          .maybeSingle();
        if (duplicateError) throw duplicateError;
        if (duplicateReceipt) {
          await supabase.from("vet_payment_transactions").update({
            status: "FAILED",
            provider_payload: { ...previousPayload, callback: stkCallback, failure_reason: "Duplicate M-Pesa receipt" },
          }).eq("id", vetPayment.id).eq("status", "PENDING");
          if (vetPayment.invoice_id) {
            await supabase.from("vet_consultation_invoices").update({ status: "ISSUED", updated_at: new Date().toISOString() })
              .eq("id", vetPayment.invoice_id).eq("status", "PENDING_PAYMENT");
          }
          return new Response(
            JSON.stringify({ error: "Duplicate M-Pesa receipt" }),
            { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }

        const providerPayload = {
          ...previousPayload,
          mpesa_receipt_number: receipt,
          callback_phone: callbackPhone,
          callback: stkCallback,
        };
        const { error: confirmError } = await supabase.rpc("confirm_vet_consultation_payment", {
          p_transaction_id: vetPayment.id,
          p_provider_reference: vetPayment.provider_reference,
          p_amount: callbackAmount,
          p_currency: "KES",
          p_provider_payload: providerPayload,
        });
        if (confirmError) throw confirmError;

        const phoneForReceipt = callbackPhone || String(previousPayload.phone || "");
        if (phoneForReceipt) {
          await sendSms(
            phoneForReceipt,
            `Dairiq: M-Pesa payment received for veterinary invoice. Receipt: ${receipt}. Thank you.`,
            vetPayment.id,
          );
        }
        return new Response(
          JSON.stringify({ message: "Veterinary invoice payment confirmed", receipt }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }

      await supabase.from("vet_payment_transactions").update({
        status: "FAILED",
        provider_payload: { ...previousPayload, callback: stkCallback, failure_reason: resultDesc || "M-Pesa payment failed" },
      }).eq("id", vetPayment.id).eq("status", "PENDING");
      if (vetPayment.invoice_id) {
        await supabase.from("vet_consultation_invoices").update({ status: "ISSUED", updated_at: new Date().toISOString() })
          .eq("id", vetPayment.invoice_id).eq("status", "PENDING_PAYMENT");
      }
      return new Response(
        JSON.stringify({ message: "Veterinary M-Pesa payment failed", reason: resultDesc }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Find the standard DairiQ subscription payment by checkout_request_id.
    let paymentQuery = supabase
      .from("payments")
      .select("id, org_id, plan_id, billing_cycle, amount, currency, status, phone, payment_method")
      .or(`checkout_request_id.eq.${checkoutRequestId},provider_ref.eq.${checkoutRequestId}`)
      .maybeSingle();

    const { data: payment, error: findErr } = await paymentQuery;

    if (findErr || !payment) {
      console.error("[mpesa-callback] Payment not found for CheckoutRequestID:", checkoutRequestId);
      return new Response(
        JSON.stringify({ error: "Payment not found" }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Idempotency: already processed
    if (payment.status === "COMPLETED" || payment.status === "FAILED" || payment.status === "CANCELLED") {
      console.log("[mpesa-callback] Payment already processed:", payment.id, "status:", payment.status);
      return new Response(
        JSON.stringify({ message: "Payment already processed" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    if (resultCode === 0) {
      // Payment succeeded — extract callback metadata
      const callbackMetadata = stkCallback.CallbackMetadata?.Item || [];
      let mpesaReceipt: string | null = null;
      let transactionDate: string | null = null;
      let callbackAmount: number | null = null;
      let callbackPhone: string | null = null;

      for (const item of callbackMetadata) {
        if (item.Name === "MpesaReceiptNumber") mpesaReceipt = item.Value;
        if (item.Name === "TransactionDate") transactionDate = String(item.Value);
        if (item.Name === "Amount") callbackAmount = Number(item.Value);
        if (item.Name === "PhoneNumber") callbackPhone = String(item.Value);
      }

      console.log("[mpesa-callback] Success. Receipt:", mpesaReceipt, "Amount:", callbackAmount);

      // Verify callback amount matches expected payment amount
      if (callbackAmount !== null && callbackAmount !== Number(payment.amount)) {
        console.error(`[mpesa-callback] Amount mismatch! Expected ${payment.amount}, got ${callbackAmount}`);
        await supabase
          .from("payments")
          .update({
            status: "FAILED",
            failure_reason: `Amount mismatch: expected ${payment.amount}, received ${callbackAmount}`,
            result_code: resultCode,
            result_description: resultDesc,
            mpesa_receipt_number: mpesaReceipt,
            updated_at: new Date().toISOString(),
          })
          .eq("id", payment.id);

        return new Response(
          JSON.stringify({ error: "Amount mismatch — payment rejected" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }

      // Idempotency: check if this M-Pesa receipt was already used for another payment
      if (mpesaReceipt) {
        const { data: existingReceipt } = await supabase
          .from("payments")
          .select("id")
          .eq("mpesa_receipt_number", mpesaReceipt)
          .eq("status", "COMPLETED")
          .neq("id", payment.id)
          .maybeSingle();

        if (existingReceipt) {
          console.error("[mpesa-callback] Duplicate M-Pesa receipt:", mpesaReceipt);
          await supabase
            .from("payments")
            .update({
              status: "FAILED",
              failure_reason: "Duplicate M-Pesa receipt number",
              mpesa_receipt_number: mpesaReceipt,
              updated_at: new Date().toISOString(),
            })
            .eq("id", payment.id);

          return new Response(
            JSON.stringify({ error: "Duplicate M-Pesa receipt" }),
            { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }
      }

      // Record the verified receipt, but do not report completion until activation commits.
      const transactionDateIso = transactionDate
        ? `${transactionDate.slice(0, 4)}-${transactionDate.slice(4, 6)}-${transactionDate.slice(6, 8)}T${transactionDate.slice(8, 10)}:${transactionDate.slice(10, 12)}:${transactionDate.slice(12, 14)}+00:00`
        : new Date().toISOString();

      const { error: receiptError } = await supabase
        .from("payments")
        .update({
          status: "PROCESSING",
          mpesa_receipt_number: mpesaReceipt,
          transaction_date: transactionDateIso,
          result_code: resultCode,
          result_description: resultDesc,
          failure_reason: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", payment.id).in("status",["PENDING","PROCESSING"]);
      if (receiptError) {
        console.error('[mpesa-callback] verified receipt could not be recorded',receiptError.message);
        return new Response(JSON.stringify({error:'Payment receipt requires reconciliation'}),{status:500,headers:{...corsHeaders,'Content-Type':'application/json'}});
      }
      console.log("[mpesa-callback] Verified receipt awaiting subscription activation:", payment.id);

      // Activate or extend the subscription
      const { data: activateResult, error: activateErr } = await supabase.rpc("activate_or_extend_subscription", {
        p_org_id: payment.org_id,
        p_plan_id: payment.plan_id,
        p_billing_cycle: payment.billing_cycle,
        p_payment_method: "mpesa",
        p_payment_id: payment.id,
        p_mpesa_receipt: mpesaReceipt || checkoutRequestId,
      });

      if (activateErr) {
        console.error("[mpesa-callback] Failed to activate subscription:", activateErr.message);
      } else {
        console.log("[mpesa-callback] Subscription activated:", JSON.stringify(activateResult));
      }

      if (activateErr || activateResult?.success !== true) {
        // The provider has collected the payment; don't report activation or start another charge.
        await supabase.from("payments").update({status:"PROCESSING",failure_reason:"RECONCILIATION_REQUIRED: M-Pesa payment received; plan activation requires review",updated_at:new Date().toISOString()}).eq("id",payment.id).is("subscription_id",null);
        return new Response(JSON.stringify({message:"Payment received; activation requires reconciliation"}), {headers:{...corsHeaders,"Content-Type":"application/json"}});
      }

      if (activateResult?.already_processed === true) {
        return new Response(JSON.stringify({message:'Payment already activated'}), {headers:{...corsHeaders,'Content-Type':'application/json'}});
      }
      // Get plan name for SMS
      const { data: plan } = await supabase
        .from("subscription_plans")
        .select("name")
        .eq("id", payment.plan_id)
        .maybeSingle();

      const planName = plan?.name || "Dairiq";
      const expiryDate = activateResult?.renews_at
        ? new Date(activateResult.renews_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
        : "next billing cycle";

      // Send confirmation SMS
      const smsPhone = callbackPhone || payment.phone;
      if (smsPhone) {
        const confirmMessage = `Dairiq: Payment of KES ${Math.round(Number(payment.amount))} received successfully. M-Pesa receipt: ${mpesaReceipt || 'N/A'}. Your ${planName} subscription is now active until ${expiryDate}. Thank you.`;
        await sendSms(smsPhone, confirmMessage, payment.id);
      }

      // Send email receipt (async, non-blocking)
      try {
        await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/send-payment-receipt`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
          },
          body: JSON.stringify({ paymentId: payment.id }),
        });
      } catch (e) {
        console.error("[mpesa-callback] Receipt email failed:", e.message);
      }

      return new Response(
        JSON.stringify({ message: "Payment completed and subscription activated" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    } else {
      // Payment failed or cancelled
      const status = resultDesc?.toLowerCase().includes("cancel") ? "CANCELLED" : "FAILED";

      await supabase
        .from("payments")
        .update({
          status,
          failure_reason: resultDesc || "Payment failed",
          result_code: resultCode,
          result_description: resultDesc,
          updated_at: new Date().toISOString(),
        })
        .eq("id", payment.id);

      console.log("[mpesa-callback] Payment", status, ":", payment.id, "Reason:", resultDesc);

      // Send failure SMS
      if (payment.phone) {
        const failMessage = status === "CANCELLED"
          ? `Dairiq: Your M-Pesa payment of KES ${Math.round(Number(payment.amount))} was cancelled. No charge was made. You can retry anytime from your Dairiq settings.`
          : `Dairiq: Your M-Pesa payment of KES ${Math.round(Number(payment.amount))} could not be completed. Reason: ${resultDesc || 'Unknown error'}. Please try again from your Dairiq settings.`;
        await sendSms(payment.phone, failMessage, payment.id);
      }

      return new Response(
        JSON.stringify({ message: `Payment ${status.toLowerCase()}`, reason: resultDesc }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
  } catch (err) {
    console.error("[mpesa-callback] Internal error:", err.message);
    return new Response(
      JSON.stringify({ error: "Internal error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
