import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json" },
});

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Authentication required" }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!url || !anonKey || !serviceKey || !secret) return json({ error: "Payout service is not configured" }, 503);

  const userClient = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } });
  const admin = createClient(url, serviceKey);
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) return json({ error: "Invalid session" }, 401);
  const user = authData.user;

  try {
    const body = await req.json();
    const action = String(body.action || "");

    if (action === "save_mpesa") {
      const holder = String(body.accountHolderName || "").trim();
      const phone = String(body.phone || "").replace(/[\s-]/g, "");
      if (holder.length < 2 || holder.length > 120 || !/^\+?254[17]\d{8}$/.test(phone)) {
        return json({ error: "Enter the account holder name and a valid Kenyan M-Pesa number in +254 format." }, 400);
      }
      const { data: profile, error: profileError } = await admin.from("veterinarian_profiles")
        .select("verification_status").eq("user_id", user.id).maybeSingle();
      if (profileError) throw profileError;
      if (profile?.verification_status !== "APPROVED") return json({ error: "Only approved veterinarians can register payout details." }, 403);

      const recipientResponse = await fetch("https://api.paystack.co/transferrecipient", {
        method: "POST",
        headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "mobile_money", name: holder, account_number: `0${phone.slice(-9)}`,
          bank_code: "MPESA", currency: "KES",
        }),
      });
      const recipient = await recipientResponse.json();
      if (!recipientResponse.ok || !recipient.status || !recipient.data?.recipient_code) {
        return json({ error: recipient.message || "Paystack could not register this M-Pesa destination." }, 502);
      }

      const { error: defaultsError } = await admin.from("vet_payout_accounts")
        .update({ is_default: false, updated_at: new Date().toISOString() })
        .eq("veterinarian_user_id", user.id).eq("status", "ACTIVE");
      if (defaultsError) throw defaultsError;
      const { data: account, error: insertError } = await admin.from("vet_payout_accounts").insert({
        veterinarian_user_id: user.id, method: "MPESA", account_holder_name: holder,
        recipient_code: recipient.data.recipient_code, destination_label: "M-PESA",
        destination_masked: `••••${phone.slice(-4)}`, currency: "KES", status: "ACTIVE", is_default: true,
      }).select("id,method,account_holder_name,destination_label,destination_masked,currency,is_default,status").single();
      if (insertError) throw insertError;
      return json({ success: true, account });
    }

    if (action === "list_banks") {
      const response = await fetch("https://api.paystack.co/bank?currency=KES&type=kepss", {
        headers: { Authorization: `Bearer ${secret}` },
      });
      const result = await response.json();
      if (!response.ok || !result?.status || !Array.isArray(result?.data)) {
        return json({ error: result?.message || "Could not load Kenyan banks from Paystack." }, 502);
      }
      const banks = result.data
        .filter((bank: Record<string, unknown>) => bank.active !== false && bank.code && bank.name)
        .map((bank: Record<string, unknown>) => ({
          code: String(bank.code), name: String(bank.name), slug: bank.slug ? String(bank.slug) : null,
        }))
        .sort((a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name));
      return new Response(JSON.stringify({ success: true, banks }), {
        status: 200,
        headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "private, max-age=3600" },
      });
    }

    if (action === "resolve_bank") {
      return json({
        error: "Paystack does not currently support automatic Kenyan bank account-name resolution. Enter the account holder name exactly as registered with the bank.",
        code: "KE_ACCOUNT_NAME_RESOLUTION_UNAVAILABLE",
      }, 400);
    }

    if (action === "save_bank") {
      const bankCode = String(body.bankCode || "").trim();
      const accountHolderName = String(body.accountHolderName || "").trim();
      const accountNumber = String(body.accountNumber || "").replace(/\s/g, "");
      if (!bankCode || bankCode.length > 32 || accountHolderName.length < 2 || accountHolderName.length > 120 ||
          !/^\d{5,20}$/.test(accountNumber)) {
        return json({ error: "Select a bank, enter the account holder name and enter a valid account number." }, 400);
      }
      const { data: profile, error: profileError } = await admin.from("veterinarian_profiles")
        .select("verification_status").eq("user_id", user.id).maybeSingle();
      if (profileError) throw profileError;
      if (profile?.verification_status !== "APPROVED") {
        return json({ error: "Only approved veterinarians can register payout details." }, 403);
      }
      const banksResponse = await fetch("https://api.paystack.co/bank?currency=KES&type=kepss", {
        headers: { Authorization: `Bearer ${secret}` },
      });
      const banksResult = await banksResponse.json();
      if (!banksResponse.ok || !banksResult?.status || !Array.isArray(banksResult?.data)) {
        return json({ error: banksResult?.message || "Could not validate the selected bank with Paystack." }, 502);
      }
      const selectedBank = banksResult.data.find((bank: Record<string, unknown>) =>
        String(bank.code) === bankCode && bank.active !== false);
      if (!selectedBank) return json({ error: "The selected bank is not currently available for Paystack KES payouts." }, 400);
      const canonicalBankName = String(selectedBank.name);

      // Kenya is not currently supported by Paystack's automatic account-name resolution API.
      // The vet supplies the account holder name; automatic name-to-account verification is unavailable for Kenya.
      const resolvedName = accountHolderName;
      const recipientResponse = await fetch("https://api.paystack.co/transferrecipient", {
        method: "POST",
        headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "kepss", name: resolvedName, account_number: accountNumber,
          bank_code: bankCode, currency: "KES",
        }),
      });
      const recipient = await recipientResponse.json();
      if (!recipientResponse.ok || !recipient.status || !recipient.data?.recipient_code) {
        return json({ error: recipient.message || "Paystack could not register this bank account." }, 502);
      }

      const { error: defaultsError } = await admin.from("vet_payout_accounts")
        .update({ is_default: false, updated_at: new Date().toISOString() })
        .eq("veterinarian_user_id", user.id).eq("status", "ACTIVE");
      if (defaultsError) throw defaultsError;
      const { data: account, error: insertError } = await admin.from("vet_payout_accounts").insert({
        veterinarian_user_id: user.id, method: "BANK", account_holder_name: resolvedName,
        recipient_code: recipient.data.recipient_code, bank_code: bankCode,
        destination_label: canonicalBankName, destination_masked: `••••${accountNumber.slice(-4)}`,
        currency: "KES", status: "ACTIVE", is_default: true,
      }).select("id,method,account_holder_name,destination_label,destination_masked,currency,is_default,status").single();
      if (insertError) throw insertError;
      return json({ success: true, account });
    }

    if (action === "list_stp_audit") {
      const { data: isAdmin, error: roleError } = await userClient.rpc("is_platform_super_admin");
      if (roleError) throw roleError;
      if (!isAdmin) return json({ error: "DairiQ platform administrator access required." }, 403);
      const { data: events, error: eventsError } = await admin.from("vet_payout_stp_audit")
        .select("id,payout_request_id,veterinarian_user_id,event_type,decision,reason,details,created_at")
        .order("created_at", { ascending: false }).limit(100);
      if (eventsError) throw eventsError;
      return json({ success: true, events: events || [] });
    }

    if (action === "update_stp_settings") {
      const { data: isAdmin, error: roleError } = await userClient.rpc("is_platform_super_admin");
      if (roleError) throw roleError;
      if (!isAdmin) return json({ error: "DairiQ platform administrator access required." }, 403);
      const maxSingle = Number(body.maxSingle);
      const dailyLimit = Number(body.dailyLimit);
      const maxDailyCount = Number(body.maxDailyCount);
      const minDestinationAgeHours = Number(body.minDestinationAgeHours);
      if (!Number.isFinite(maxSingle) || !Number.isFinite(dailyLimit) || !Number.isInteger(maxDailyCount) ||
          !Number.isInteger(minDestinationAgeHours) || maxSingle < 10 || dailyLimit < maxSingle ||
          maxDailyCount < 1 || minDestinationAgeHours < 0 || minDestinationAgeHours > 720) {
        return json({ error: "Invalid STP limits." }, 400);
      }
      const { error: updateError } = await admin.from("vet_platform_settings").update({
        payout_stp_enabled: body.enabled === true, payout_stp_max_single: maxSingle,
        payout_stp_daily_limit: dailyLimit, payout_stp_max_daily_count: maxDailyCount,
        payout_stp_min_destination_age_hours: minDestinationAgeHours,
        updated_at: new Date().toISOString(), updated_by: user.id,
      }).eq("id", 1);
      if (updateError) throw updateError;
      return json({ success: true });
    }

    if (action === "process_stp_request") {
      const requestId = String(body.requestId || "");
      if (!/^[0-9a-f-]{36}$/i.test(requestId)) return json({ error: "Invalid payout request." }, 400);
      // The RPC derives the vet identity from the authenticated JWT and atomically evaluates STP eligibility.
      const { data: claimed, error: claimError } = await userClient.rpc("claim_vet_payout_request_stp", { p_request_id: requestId });
      if (claimError) {
        const message = claimError.message || "Payout request could not be claimed.";
        if (/already|not awaiting|processing|claimed/i.test(message)) {
          return json({ error: "This payout has already been claimed or is being processed. Refresh the payout status before taking further action." }, 409);
        }
        throw claimError;
      }
      if (!claimed?.eligible) return json({ success: true, automatic: false, manualReview: true, reason: claimed?.reason || "Manual review required." });
      const reference = `dairiq_vet_payout_${requestId.replaceAll("-", "")}`;
      const { error: referenceError } = await admin.from("vet_payout_requests")
        .update({ provider: "PAYSTACK", provider_reference: reference, updated_at: new Date().toISOString() })
        .eq("id", requestId).eq("status", "PROCESSING");
      if (referenceError) throw referenceError;
      const transferResponse = await fetch("https://api.paystack.co/transfer", {
        method: "POST",
        headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "balance", amount: Math.round(Number(claimed.amount) * 100),
          recipient: claimed.recipient_code, reason: `DairiQ veterinarian STP payout ${requestId}`,
          reference, currency: claimed.currency,
        }),
      });
      let transfer: Record<string, any>;
      try { transfer = await transferResponse.json(); }
      catch { transfer = {}; }
      if (!transferResponse.ok || !transfer.status || !transfer.data) {
        // Do not release funds or submit a second transfer on an ambiguous provider response.
        await admin.from("vet_payout_stp_audit").insert({
          payout_request_id: requestId, veterinarian_user_id: user.id, event_type: "TRANSFER_SUBMITTED",
          decision: "PENDING", reason: transfer.message || "Paystack response requires reconciliation.",
          details: { http_status: transferResponse.status, reference },
        });
        return json({ success: true, automatic: true, status: "PROCESSING", reference,
          message: "The payout was submitted for provider reconciliation. It will not be resubmitted automatically." }, 202);
      }
      const providerStatus = String(transfer.data.status || "pending").toLowerCase();
      const { error: finalizeError } = await admin.rpc("finalize_vet_payout_transfer", {
        p_request_id: requestId, p_status: "PROCESSING", p_provider_reference: reference,
        p_transfer_code: transfer.data.transfer_code || null, p_failure_reason: null,
      });
      if (finalizeError) throw finalizeError;
      await admin.from("vet_payout_stp_audit").insert({
        payout_request_id: requestId, veterinarian_user_id: user.id, event_type: "TRANSFER_SUBMITTED",
        decision: providerStatus === "otp" ? "MANUAL_REVIEW" : "PENDING",
        reason: providerStatus === "otp" ? "Paystack requires business-owner OTP approval." : "Transfer accepted by Paystack; awaiting verified final status.",
        details: { reference, transfer_code: transfer.data.transfer_code || null, provider_status: providerStatus },
      });
      return json({ success: true, automatic: true, status: providerStatus, otpRequired: providerStatus === "otp",
        reference, message: transfer.message || "Transfer submitted to Paystack." });
    }

    if (action === "process_request" || action === "finalize_otp" || action === "verify_request") {
      const { data: isAdmin, error: roleError } = await userClient.rpc("is_platform_super_admin");
      if (roleError) throw roleError;
      if (!isAdmin) return json({ error: "DairiQ super administrator access required." }, 403);
      const requestId = String(body.requestId || "");
      if (!/^[0-9a-f-]{36}$/i.test(requestId)) return json({ error: "Invalid payout request." }, 400);

      if (action === "verify_request") {
        const { data: payout, error: payoutError } = await admin.from("vet_payout_requests")
          .select("id, amount, currency, status, provider_reference, transfer_code")
          .eq("id", requestId).single();
        if (payoutError) throw payoutError;
        if (payout.status !== "PROCESSING" || !payout.provider_reference) {
          return json({ error: "This payout is not awaiting transfer verification." }, 409);
        }
        const verifyResponse = await fetch(`https://api.paystack.co/transfer/verify/${encodeURIComponent(payout.provider_reference)}`, {
          headers: { Authorization: `Bearer ${secret}` },
        });
        const verification = await verifyResponse.json();
        if (!verifyResponse.ok || !verification?.status || !verification?.data) {
          return json({ error: verification?.message || "Paystack has not returned a transfer record yet. Keep this request open and check again." }, 503);
        }
        const transfer = verification.data;
        if (String(transfer.reference || "") !== payout.provider_reference ||
            Math.round(Number(transfer.amount)) !== Math.round(Number(payout.amount) * 100) ||
            String(transfer.currency || "").toUpperCase() !== String(payout.currency).toUpperCase()) {
          return json({ error: "Paystack transfer details do not match this payout. The request is held for reconciliation." }, 409);
        }
        const providerStatus = String(transfer.status || "").toLowerCase();
        const finalStatus = providerStatus === "success" ? "PAID"
          : providerStatus === "reversed" ? "REVERSED"
          : ["failed", "abandoned", "blocked", "rejected"].includes(providerStatus) ? "FAILED"
          : "PROCESSING";
        const { error: finalizeError } = await admin.rpc("finalize_vet_payout_transfer", {
          p_request_id: requestId, p_status: finalStatus,
          p_provider_reference: payout.provider_reference,
          p_transfer_code: transfer.transfer_code || payout.transfer_code,
          p_failure_reason: finalStatus === "FAILED" || finalStatus === "REVERSED" ? (transfer.reason || providerStatus) : null,
        });
        if (finalizeError) throw finalizeError;
        return json({ success: true, status: providerStatus, finalStatus, otpRequired: providerStatus === "otp" });
      }

      if (action === "process_request") {
        const { data: claimed, error: claimError } = await admin.rpc("claim_vet_payout_request", {
          p_request_id: requestId, p_admin_user_id: user.id,
        });
        if (claimError) {
          const message = claimError.message || "Payout request could not be claimed.";
          if (/already|not awaiting|processing|claimed/i.test(message)) {
            return json({ error: "This payout has already been claimed or is being processed. Refresh the payout status before taking further action." }, 409);
          }
          throw claimError;
        }
        const reference = `dairiq_vet_payout_${requestId.replaceAll("-", "")}`;
        const { error: referenceError } = await admin.from("vet_payout_requests")
          .update({ provider_reference: reference, updated_at: new Date().toISOString() })
          .eq("id", requestId).eq("status", "PROCESSING");
        if (referenceError) throw referenceError;
        const transferResponse = await fetch("https://api.paystack.co/transfer", {
          method: "POST",
          headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            source: "balance", amount: Math.round(Number(claimed.amount) * 100),
            recipient: claimed.recipient_code, reason: `DairiQ veterinarian payout ${requestId}`,
            reference, currency: claimed.currency,
          }),
        });
        const transfer = await transferResponse.json();
        if (!transferResponse.ok || !transfer.status) {
          await admin.rpc("finalize_vet_payout_transfer", {
            p_request_id: requestId, p_status: "FAILED", p_provider_reference: reference,
            p_failure_reason: transfer.message || "Paystack rejected the transfer",
          });
          return json({ error: transfer.message || "Paystack could not initiate this payout." }, 502);
        }
        const status = String(transfer.data?.status || "").toLowerCase();
        await admin.rpc("finalize_vet_payout_transfer", {
          p_request_id: requestId, p_status: "PROCESSING", p_provider_reference: reference,
          p_transfer_code: transfer.data?.transfer_code || null,
        });
        return json({
          success: true, status: status || "pending", otpRequired: status === "otp",
          transferCode: transfer.data?.transfer_code || null, message: transfer.message,
        });
      }

      const otp = String(body.otp || "").trim();
      if (!/^\d{4,8}$/.test(otp)) return json({ error: "Enter the transfer approval OTP." }, 400);
      const { data: payout, error: payoutError } = await admin.from("vet_payout_requests")
        .select("id,transfer_code,provider_reference,status").eq("id", requestId).single();
      if (payoutError) throw payoutError;
      if (payout.status !== "PROCESSING" || !payout.transfer_code) return json({ error: "This payout is not awaiting OTP approval." }, 409);
      const finalizeResponse = await fetch("https://api.paystack.co/transfer/finalize_transfer", {
        method: "POST",
        headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
        body: JSON.stringify({ transfer_code: payout.transfer_code, otp }),
      });
      const finalized = await finalizeResponse.json();
      if (!finalizeResponse.ok || !finalized.status) return json({ error: finalized.message || "Paystack could not approve the transfer." }, 502);
      return json({ success: true, status: finalized.data?.status || "pending", message: finalized.message });
    }

    return json({ error: "Unknown payout action." }, 400);
  } catch (error) {
    console.error("[vet-payouts]", error);
    return json({ error: error instanceof Error ? error.message : "Payout operation failed." }, 500);
  }
});
