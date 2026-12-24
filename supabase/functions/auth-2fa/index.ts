import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// ============ Crypto-secure OTP generation ============
function generateSecureOTP(): string {
  const buffer = new Uint8Array(6);
  crypto.getRandomValues(buffer);
  let otp = "";
  for (let i = 0; i < 6; i++) {
    otp += (buffer[i] % 10).toString();
  }
  return otp;
}

// ============ Recovery code generation ============
function generateRecoveryCode(): string {
  const buffer = new Uint8Array(8);
  crypto.getRandomValues(buffer);
  const part1 = Array.from(buffer.slice(0, 4)).map(b => (b % 10).toString()).join("");
  const part2 = Array.from(buffer.slice(4, 8)).map(b => (b % 10).toString()).join("");
  return `${part1}-${part2}`;
}

// ============ Hash OTP using the database function ============
async function hashOtp(supabase: any, otp: string): Promise<string> {
  const { data, error } = await supabase.rpc("hash_otp", { p_otp: otp });
  if (error) throw new Error("Failed to hash OTP");
  return data;
}

// ============ Send SMS via existing send-sms function ============
async function sendSms(phone: string, message: string) {
  try {
    const smsUrl = `${Deno.env.get("SUPABASE_URL")}/functions/v1/send-sms`;
    const response = await fetch(smsUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
      },
      body: JSON.stringify({ phone_number: phone, message, reference: "2fa" }),
    });
    if (!response.ok) return false;
    const result = await response.json();
    return result?.sent === true;
  } catch (e) {
    console.error("[auth-2fa] SMS send failed:", e instanceof Error ? e.message : "Unknown error");
    return false;
  }
}

// ============ Send email via Resend ============
async function sendOtpEmail(email: string, otp: string) {
  const resendApiKey = Deno.env.get("RESEND_API_KEY");
  if (!resendApiKey) {
    console.error("[auth-2fa] RESEND_API_KEY not configured");
    return false;
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  let fromEmail = "noreply@dairiq.com";
  const { data: settings } = await supabase
    .from("site_settings")
    .select("from_email")
    .eq("id", 1)
    .maybeSingle();
  if (settings?.from_email) fromEmail = settings.from_email;

  const html = `
    <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto;">
      <div style="background: #0d4a36; color: white; padding: 20px; text-align: center; border-radius: 8px 8px 0 0;">
        <h1 style="margin: 0; font-size: 22px;">DairiQ Security Code</h1>
      </div>
      <div style="padding: 24px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 8px 8px;">
        <p style="color: #4b5563; line-height: 1.6; font-size: 14px;">
          Your DairiQ verification code is:
        </p>
        <p style="font-size: 32px; font-weight: bold; letter-spacing: 6px; color: #0d4a36; text-align: center; margin: 20px 0;">
          ${otp}
        </p>
        <p style="color: #4b5563; line-height: 1.6; font-size: 14px;">
          This code expires in 10 minutes.
        </p>
        <p style="color: #9ca3af; font-size: 12px; margin-top: 24px;">
          If you did not request this code, please secure your account and contact DairiQ support.
        </p>
      </div>
    </div>
  `;

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: `DairiQ <${fromEmail}>`,
        to: [email],
        subject: "Your DairiQ security code",
        html,
      }),
    });
    return response.ok;
  } catch (e) {
    console.error("[auth-2fa] Email send failed:", e instanceof Error ? e.message : "Unknown error");
    return false;
  }
}

// ============ Rate limiting ============
async function checkRateLimit(supabase: any, userId: string | null, ip: string): Promise<{ allowed: boolean; message?: string }> {
  const windowStart = new Date(Date.now() - 15 * 60 * 1000).toISOString();

  // Per-account limit: max 3 per 15 min
  if (userId) {
    const { count: userCount } = await supabase
      .from("two_factor_rate_limits")
      .select("*", { count: "exact", head: true })
      .eq("user_id", userId)
      .gte("created_at", windowStart);
    if (userCount && userCount >= 3) {
      return { allowed: false, message: "Too many verification requests. Please try again later." };
    }
  }

  // Per-IP limit: max 5 per 15 min
  const { count: ipCount } = await supabase
    .from("two_factor_rate_limits")
    .select("*", { count: "exact", head: true })
    .eq("ip_address", ip)
    .gte("created_at", windowStart);
  if (ipCount && ipCount >= 5) {
    return { allowed: false, message: "Too many verification requests from this device. Please try again later." };
  }

  return { allowed: true };
}

async function recordRateLimit(supabase: any, userId: string | null, ip: string) {
  await supabase.from("two_factor_rate_limits").insert({
    user_id: userId,
    ip_address: ip,
  });
}

// ============ Audit log ============
async function auditLog(supabase: any, userId: string | null, action: string, ip: string, userAgent: string, metadata: any = {}) {
  await supabase.from("two_factor_audit_log").insert({
    user_id: userId,
    action,
    ip_address: ip,
    user_agent: userAgent,
    metadata,
  });
}

// ============ Extract session ID from JWT ============
function extractSessionId(jwt: string): string {
  try {
    const payload = JSON.parse(atob(jwt.split(".")[1]));
    return payload.jti || payload.session_id || payload.sub || "unknown";
  } catch {
    return "unknown";
  }
}

// ============ Platform Super Admin OTP session binding ============
// Never trust the request's user ID, destination or session ID as verification evidence.
const SESSION_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type AdminLogin = {userId:string;sessionId:string;legacyKey:string;expiresAt:string;confirmedEmail:string};
async function platformSuperAdmin(supabase:any,userId:string):Promise<boolean> {
  const {data,error}=await supabase.from("platform_users").select("platform_role").eq("user_id",userId).eq("platform_role","SUPER_ADMIN").maybeSingle();
  if(error)throw new Error("Cannot verify platform role");
  return data?.platform_role==="SUPER_ADMIN";
}
async function verifiedAdminLogin(supabase:any,header:string|null,expectedUser:string):Promise<AdminLogin|null> {
  if(!header?.startsWith("Bearer "))return null;
  const token=header.slice(7);
  const {data,error}=await supabase.auth.getUser(token);
  if(error||!data.user||data.user.id!==expectedUser||!data.user.email_confirmed_at)return null;
  try{
    const payload=JSON.parse(atob(token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/")));
    if(payload.sub!==data.user.id||payload.role!=="authenticated"||payload.is_anonymous===true||
      typeof payload.session_id!=="string"||!SESSION_UUID.test(payload.session_id)||
      typeof payload.exp!=="number"||payload.exp<=Date.now()/1000)return null;
    const legacyKey=typeof payload.jti==="string"&&payload.jti ? payload.jti : payload.session_id;
    return {userId:data.user.id,sessionId:payload.session_id,legacyKey,expiresAt:new Date(payload.exp*1000).toISOString(),confirmedEmail:data.user.email||""};
  }catch{return null}
}
function platformError(message:string,status=403){return new Response(JSON.stringify({error:message}),{status,headers:{...corsHeaders,"Content-Type":"application/json"}})}

// ============ Get client IP ============
function getClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  const realIp = req.headers.get("x-real-ip");
  if (realIp) return realIp;
  return "0.0.0.0";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const { action: opAction } = body;
    const ip = getClientIp(req);
    const userAgent = req.headers.get("user-agent") || "unknown";
    const authHeader = req.headers.get("Authorization");

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // ============ REQUEST_OTP ============
    // Sends an OTP to the user's preferred method. Used for login, enable, disable, change_method, verify_phone, verify_email.
    if (opAction === "request_otp") {
      const { userId, channel, purpose, phone, email } = body;

      if (!userId || !channel || !purpose) {
        return new Response(JSON.stringify({ error: "Missing required fields" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Super Admin login challenges must originate from their actual authenticated session.
      const adminLogin=purpose==="login"&&await platformSuperAdmin(supabase,userId);
      const adminIdentity=adminLogin?await verifiedAdminLogin(supabase,authHeader,userId):null;
      if(adminLogin&&!adminIdentity)return platformError("Sign in again before requesting your administrator code.",401);

      // Rate limit check
      const rateLimit = await checkRateLimit(supabase, userId, ip);
      if (!rateLimit.allowed) {
        return new Response(JSON.stringify({ error: rateLimit.message }), {
          status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Determine destination
      let destination = "";
      let otpChannel = channel;

      if (purpose === "login") {
        // For login, get the user's 2FA settings to determine channel and destination
        const { data: settings } = await supabase
          .from("user_2fa_settings")
          .select("*")
          .eq("user_id", userId)
          .maybeSingle();

        // Check if 2FA is mandatory due to any role (platform, org, or farm)
        const { data: platformRequired } = await supabase
          .rpc("is_user_2fa_required", { p_user_id: userId });

        if (!settings || !settings.two_factor_enabled) {
          if (!platformRequired) {
            return new Response(JSON.stringify({ error: "2FA is not enabled for this account" }), {
              status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
          }
          // 2FA is platform-mandated but user hasn't set up their own settings.
          // Default to email and use their auth email.
          const { data: userEmail } = await supabase
            .rpc("get_user_email", { p_user_id: userId });
          otpChannel = "email";
          destination = userEmail || email || "";
        } else {
          otpChannel = settings.two_factor_method;
          if (otpChannel === "sms") {
            destination = settings.two_factor_phone || phone || "";
          } else {
            destination = settings.two_factor_email || email || "";
          }
        }
      } else if (purpose === "verify_phone") {
        destination = phone || "";
        otpChannel = "sms";
      } else if (purpose === "verify_email") {
        destination = email || "";
        otpChannel = "email";
      } else {
        // enable, disable, change_method — use provided channel/destination,
        // falling back to the user's existing 2FA settings if not provided
        if (otpChannel === "sms") {
          destination = phone || "";
        } else {
          destination = email || "";
        }

        // If no destination was provided, look up the user's existing 2FA settings
        if (!destination) {
          const { data: existingSettings } = await supabase
            .from("user_2fa_settings")
            .select("two_factor_method, two_factor_phone, two_factor_email")
            .eq("user_id", userId)
            .maybeSingle();

          if (existingSettings) {
            otpChannel = existingSettings.two_factor_method || otpChannel;
            if (otpChannel === "sms") {
              destination = existingSettings.two_factor_phone || "";
            } else {
              destination = existingSettings.two_factor_email || "";
            }
          }
        }

        // If still no destination, extract email from the JWT token
        if (!destination && authHeader && authHeader.startsWith("Bearer ")) {
          try {
            const token = authHeader.replace("Bearer ", "");
            const payload = JSON.parse(atob(token.split(".")[1]));
            if (payload.email) {
              otpChannel = "email";
              destination = payload.email;
            }
          } catch {}
        }
      }

      // A Super Admin code goes only to the confirmed account email or a previously
      // verified configured destination. Client-supplied destinations are never used.
      if(adminIdentity){
        const {data:adminSettings,error:adminSettingsError}=await supabase.from("user_2fa_settings").select("two_factor_enabled,two_factor_method,two_factor_phone,two_factor_phone_verified,two_factor_email,two_factor_email_verified").eq("user_id",adminIdentity.userId).maybeSingle();
        if(adminSettingsError)return platformError("Could not check your administrator verification settings.",503);
        if(adminSettings?.two_factor_enabled&&adminSettings.two_factor_method==="sms"&&adminSettings.two_factor_phone_verified&&adminSettings.two_factor_phone){
          otpChannel="sms";destination=adminSettings.two_factor_phone;
        }else if(adminSettings?.two_factor_enabled&&adminSettings.two_factor_method==="email"&&adminSettings.two_factor_email_verified&&adminSettings.two_factor_email){
          otpChannel="email";destination=adminSettings.two_factor_email;
        }else{otpChannel="email";destination=adminIdentity.confirmedEmail}
      }

      if (!destination) {
        return new Response(JSON.stringify({ error: "No delivery destination available" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Invalidate previous active challenges for this user
      await supabase
        .from("two_factor_challenges")
        .delete()
        .eq("user_id", userId)
        .is("verified_at", null);

      // Generate OTP and hash
      const otp = generateSecureOTP();
      const otpHash = await hashOtp(supabase, otp);

      // Create challenge
      const { data: challenge, error: challengeErr } = await supabase
        .from("two_factor_challenges")
        .insert({
          user_id: userId,
          channel: otpChannel,
          otp_hash: otpHash,
          expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
          ip_address: ip,
          user_agent: userAgent,
          purpose,
        })
        .select("id")
        .single();

      if (challengeErr) {
        console.error("[auth-2fa] Failed to create challenge:", challengeErr.message);
        return new Response(JSON.stringify({ error: "Failed to create verification challenge" }), {
          status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Bind the challenge before sending the OTP. No unbound admin OTP may become staff access.
      if(adminIdentity){
        const bound=await supabase.rpc("staff_admin_bind_platform_challenge",{p_challenge:challenge.id,p_actor:adminIdentity.userId,p_session:adminIdentity.sessionId});
        if(bound.error||bound.data!==true){
          await supabase.from("two_factor_challenges").delete().eq("id",challenge.id);
          return platformError("Could not bind your administrator verification. Sign in again and retry.",503);
        }
      }
      // Record rate limit
      await recordRateLimit(supabase, userId, ip);

      // Send OTP
      let sent = false;
      if (otpChannel === "sms") {
        const smsMessage = `Dairiq security code: ${otp}. This code expires in 10 minutes. Do not share this code with anyone.`;
        sent = await sendSms(destination, smsMessage);
      } else {
        sent = await sendOtpEmail(destination, otp);
      }

      if (!sent) {
        // Delete the challenge since delivery failed
        await supabase.from("two_factor_challenges").delete().eq("id", challenge.id);
        return new Response(JSON.stringify({
          error: "Failed to send verification code. Please try again or contact support.",
        }), {
          status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      await auditLog(supabase, userId, "OTP_REQUESTED", ip, userAgent, { channel: otpChannel, purpose });

      return new Response(JSON.stringify({
        success: true,
        challengeId: challenge.id,
        channel: otpChannel,
        message: `Verification code sent via ${otpChannel}.`,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ============ VERIFY_OTP ============
    if (opAction === "verify_otp") {
      const { challengeId, otp, sessionId } = body;

      if (!challengeId || !otp || !sessionId) {
        return new Response(JSON.stringify({ error: "Missing required fields" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Get the challenge
      const { data: challenge, error: challengeErr } = await supabase
        .from("two_factor_challenges")
        .select("*")
        .eq("id", challengeId)
        .maybeSingle();

      if (challengeErr || !challenge) {
        return new Response(JSON.stringify({ error: "Invalid or expired verification challenge" }), {
          status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Super Admin login is verified atomically against the server-bound challenge.
      // This branch never issues a proof from the legacy client-selected session ID.
      if(challenge.purpose==="login"&&await platformSuperAdmin(supabase,challenge.user_id)){
        const admin=await verifiedAdminLogin(supabase,authHeader,challenge.user_id);
        if(!admin||sessionId!==admin.legacyKey)return platformError("Sign in again and request a new administrator code.",401);
        const otpHash=await hashOtp(supabase,otp);
        const verified=await supabase.rpc("staff_admin_verify_platform_challenge",{
          p_challenge:challengeId,p_actor:admin.userId,p_session:admin.sessionId,p_otp_hash:otpHash,
          p_token_expires:admin.expiresAt,p_legacy_session_key:admin.legacyKey,p_ip:ip,p_agent:userAgent,
        });
        if(verified.error)return platformError("Could not verify your administrator session. Please retry.",503);
        if(verified.data?.ok!==true){
          if(verified.data?.reason==="invalid"){
            await auditLog(supabase,admin.userId,"OTP_VERIFICATION_FAILED",ip,userAgent,{challengeId});
            return new Response(JSON.stringify({error:"That code is invalid.",remainingAttempts:verified.data.remainingAttempts}),{status:400,headers:{...corsHeaders,"Content-Type":"application/json"}});
          }
          if(verified.data?.reason==="too_many")return platformError("Too many attempts. Please request a new code.",429);
          return platformError("That code is expired, already used or from another session. Please request a new code.",400);
        }
        await auditLog(supabase,admin.userId,"OTP_VERIFIED",ip,userAgent,{challengeId,purpose:"login"});
        await auditLog(supabase,admin.userId,"2FA_LOGIN_SUCCESS",ip,userAgent,{});
        return new Response(JSON.stringify({success:true,purpose:"login",message:"Verification successful."}),{headers:{...corsHeaders,"Content-Type":"application/json"}});
      }

      // Check if already verified (single-use)
      if (challenge.verified_at) {
        return new Response(JSON.stringify({ error: "This verification code has already been used. Please request a new one." }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Check expiry
      if (new Date(challenge.expires_at) < new Date()) {
        return new Response(JSON.stringify({ error: "That code has expired. Please request a new code." }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Check max attempts
      if (challenge.attempts >= challenge.max_attempts) {
        return new Response(JSON.stringify({ error: "Too many attempts. Please request a new code." }), {
          status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Increment attempts
      await supabase
        .from("two_factor_challenges")
        .update({ attempts: challenge.attempts + 1 })
        .eq("id", challengeId);

      // Hash the provided OTP and compare
      const providedHash = await hashOtp(supabase, otp);
      if (providedHash !== challenge.otp_hash) {
        await auditLog(supabase, challenge.user_id, "OTP_VERIFICATION_FAILED", ip, userAgent, {
          challengeId, attempts: challenge.attempts + 1,
        });
        const remaining = challenge.max_attempts - (challenge.attempts + 1);
        return new Response(JSON.stringify({
          error: "That code is invalid.",
          remainingAttempts: remaining,
        }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // OTP verified — mark challenge as verified
      await supabase
        .from("two_factor_challenges")
        .update({ verified_at: new Date().toISOString() })
        .eq("id", challengeId);

      await auditLog(supabase, challenge.user_id, "OTP_VERIFIED", ip, userAgent, {
        challengeId, purpose: challenge.purpose,
      });

      // If this was a login verification, create a session verification record
      if (challenge.purpose === "login") {
        // Get session expiry from the JWT
        let sessionExpiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString(); // default 1 hour
        if (authHeader && authHeader.startsWith("Bearer ")) {
          try {
            const token = authHeader.replace("Bearer ", "");
            const payload = JSON.parse(atob(token.split(".")[1]));
            if (payload.exp) {
              sessionExpiresAt = new Date(payload.exp * 1000).toISOString();
            }
          } catch {}
        }

        await supabase.from("two_factor_session_verifications").insert({
          user_id: challenge.user_id,
          session_id: sessionId,
          verified_at: new Date().toISOString(),
          expires_at: sessionExpiresAt,
          ip_address: ip,
          user_agent: userAgent,
        });

        await auditLog(supabase, challenge.user_id, "2FA_LOGIN_SUCCESS", ip, userAgent, {});
      }

      return new Response(JSON.stringify({
        success: true,
        purpose: challenge.purpose,
        message: "Verification successful.",
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ============ ENABLE_2FA ============
    // Requires: authenticated user, verified OTP (purpose = 'enable')
    if (opAction === "enable_2fa") {
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return new Response(JSON.stringify({ error: "Authentication required" }), {
          status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const userClient = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_ANON_KEY")!,
        { global: { headers: { Authorization: authHeader } } },
      );

      const { data: { user }, error: authErr } = await userClient.auth.getUser();
      if (authErr || !user) {
        return new Response(JSON.stringify({ error: "Invalid session" }), {
          status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { challengeId, otp, method, phone, email } = body;

      if (!challengeId || !otp || !method) {
        return new Response(JSON.stringify({ error: "Missing required fields" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Verify the OTP challenge
      const { data: challenge } = await supabase
        .from("two_factor_challenges")
        .select("*")
        .eq("id", challengeId)
        .eq("user_id", user.id)
        .eq("purpose", "enable")
        .maybeSingle();

      if (!challenge || challenge.verified_at) {
        return new Response(JSON.stringify({ error: "Invalid or expired verification challenge" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (new Date(challenge.expires_at) < new Date()) {
        return new Response(JSON.stringify({ error: "That code has expired. Please request a new code." }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const providedHash = await hashOtp(supabase, otp);
      if (providedHash !== challenge.otp_hash) {
        return new Response(JSON.stringify({ error: "That code is invalid." }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Mark challenge as verified
      await supabase
        .from("two_factor_challenges")
        .update({ verified_at: new Date().toISOString() })
        .eq("id", challengeId);

      // Enable 2FA
      const settingsData: any = {
        user_id: user.id,
        two_factor_enabled: true,
        two_factor_method: method,
        two_factor_enabled_at: new Date().toISOString(),
      };

      if (method === "sms") {
        settingsData.two_factor_phone = phone;
        settingsData.two_factor_phone_verified = true;
      } else {
        settingsData.two_factor_email = email || user.email;
        settingsData.two_factor_email_verified = true;
      }

      await supabase
        .from("user_2fa_settings")
        .upsert(settingsData, { onConflict: "user_id" });

      // Generate recovery codes
      const recoveryCodes: string[] = [];
      const recoveryHashes: string[] = [];
      for (let i = 0; i < 10; i++) {
        const code = generateRecoveryCode();
        recoveryCodes.push(code);
        recoveryHashes.push(await hashOtp(supabase, code));
      }

      // Delete old recovery codes and insert new ones
      await supabase.from("two_factor_recovery_codes").delete().eq("user_id", user.id);
      const recoveryRows = recoveryHashes.map(hash => ({ user_id: user.id, code_hash: hash }));
      await supabase.from("two_factor_recovery_codes").insert(recoveryRows);

      await supabase
        .from("user_2fa_settings")
        .update({ recovery_codes_generated_at: new Date().toISOString() })
        .eq("user_id", user.id);

      await auditLog(supabase, user.id, "2FA_ENABLED", ip, userAgent, { method });

      return new Response(JSON.stringify({
        success: true,
        recoveryCodes,
        message: "Two-factor authentication enabled. Save your recovery codes in a safe place.",
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ============ DISABLE_2FA ============
    // Requires: authenticated user, current password, verified OTP (purpose = 'disable')
    if (opAction === "disable_2fa") {
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return new Response(JSON.stringify({ error: "Authentication required" }), {
          status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const userClient = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_ANON_KEY")!,
        { global: { headers: { Authorization: authHeader } } },
      );

      const { data: { user }, error: authErr } = await userClient.auth.getUser();
      if (authErr || !user) {
        return new Response(JSON.stringify({ error: "Invalid session" }), {
          status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { challengeId, otp, password } = body;

      if (!challengeId || !otp || !password) {
        return new Response(JSON.stringify({ error: "Missing required fields: challengeId, otp, password" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Verify password by attempting re-authentication
      const { error: pwError } = await userClient.auth.signInWithPassword({
        email: user.email || "",
        password,
      });
      if (pwError) {
        return new Response(JSON.stringify({ error: "Current password is incorrect" }), {
          status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Verify OTP
      const { data: challenge } = await supabase
        .from("two_factor_challenges")
        .select("*")
        .eq("id", challengeId)
        .eq("user_id", user.id)
        .eq("purpose", "disable")
        .maybeSingle();

      if (!challenge || challenge.verified_at) {
        return new Response(JSON.stringify({ error: "Invalid or expired verification challenge" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (new Date(challenge.expires_at) < new Date()) {
        return new Response(JSON.stringify({ error: "That code has expired. Please request a new code." }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const providedHash = await hashOtp(supabase, otp);
      if (providedHash !== challenge.otp_hash) {
        return new Response(JSON.stringify({ error: "That code is invalid." }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Disable 2FA
      await supabase
        .from("two_factor_challenges")
        .update({ verified_at: new Date().toISOString() })
        .eq("id", challengeId);

      await supabase
        .from("user_2fa_settings")
        .update({
          two_factor_enabled: false,
          two_factor_enabled_at: null,
        })
        .eq("user_id", user.id);

      // Delete recovery codes
      await supabase.from("two_factor_recovery_codes").delete().eq("user_id", user.id);

      // Delete session verifications (force re-auth on next login)
      await supabase.from("two_factor_session_verifications").delete().eq("user_id", user.id);

      await auditLog(supabase, user.id, "2FA_DISABLED", ip, userAgent, {});

      return new Response(JSON.stringify({
        success: true,
        message: "Two-factor authentication has been disabled.",
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ============ CHANGE_METHOD ============
    // Requires: authenticated user, verified OTP (purpose = 'change_method')
    if (opAction === "change_method") {
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return new Response(JSON.stringify({ error: "Authentication required" }), {
          status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const userClient = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_ANON_KEY")!,
        { global: { headers: { Authorization: authHeader } } },
      );

      const { data: { user }, error: authErr } = await userClient.auth.getUser();
      if (authErr || !user) {
        return new Response(JSON.stringify({ error: "Invalid session" }), {
          status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { challengeId, otp, newMethod, phone, email } = body;

      if (!challengeId || !otp || !newMethod) {
        return new Response(JSON.stringify({ error: "Missing required fields" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Verify OTP
      const { data: challenge } = await supabase
        .from("two_factor_challenges")
        .select("*")
        .eq("id", challengeId)
        .eq("user_id", user.id)
        .eq("purpose", "change_method")
        .maybeSingle();

      if (!challenge || challenge.verified_at) {
        return new Response(JSON.stringify({ error: "Invalid or expired verification challenge" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (new Date(challenge.expires_at) < new Date()) {
        return new Response(JSON.stringify({ error: "That code has expired. Please request a new code." }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const providedHash = await hashOtp(supabase, otp);
      if (providedHash !== challenge.otp_hash) {
        return new Response(JSON.stringify({ error: "That code is invalid." }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Update method
      await supabase
        .from("two_factor_challenges")
        .update({ verified_at: new Date().toISOString() })
        .eq("id", challengeId);

      const updateData: any = { two_factor_method: newMethod };
      if (newMethod === "sms") {
        updateData.two_factor_phone = phone;
        updateData.two_factor_phone_verified = true;
      } else {
        updateData.two_factor_email = email || user.email;
        updateData.two_factor_email_verified = true;
      }

      await supabase
        .from("user_2fa_settings")
        .update(updateData)
        .eq("user_id", user.id);

      await auditLog(supabase, user.id, "2FA_METHOD_CHANGED", ip, userAgent, { newMethod });

      return new Response(JSON.stringify({
        success: true,
        message: `Two-factor method changed to ${newMethod}.`,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ============ USE_RECOVERY_CODE ============
    if (opAction === "use_recovery_code") {
      const { userId, recoveryCode, sessionId } = body;

      if (!userId || !recoveryCode || !sessionId) {
        return new Response(JSON.stringify({ error: "Missing required fields" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Hash the provided recovery code
      const codeHash = await hashOtp(supabase, recoveryCode.trim());

      // Find an unused matching recovery code
      const { data: recovery, error: recoveryErr } = await supabase
        .from("two_factor_recovery_codes")
        .select("id, used_at")
        .eq("user_id", userId)
        .eq("code_hash", codeHash)
        .is("used_at", null)
        .maybeSingle();

      if (recoveryErr || !recovery) {
        await auditLog(supabase, userId, "RECOVERY_CODE_FAILED", ip, userAgent, {});
        return new Response(JSON.stringify({ error: "Invalid or already used recovery code." }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Mark recovery code as used
      await supabase
        .from("two_factor_recovery_codes")
        .update({ used_at: new Date().toISOString() })
        .eq("id", recovery.id);

      // Create session verification
      let sessionExpiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      if (authHeader && authHeader.startsWith("Bearer ")) {
        try {
          const token = authHeader.replace("Bearer ", "");
          const payload = JSON.parse(atob(token.split(".")[1]));
          if (payload.exp) sessionExpiresAt = new Date(payload.exp * 1000).toISOString();
        } catch {}
      }

      await supabase.from("two_factor_session_verifications").insert({
        user_id: userId,
        session_id: sessionId,
        verified_at: new Date().toISOString(),
        expires_at: sessionExpiresAt,
        ip_address: ip,
        user_agent: userAgent,
      });

      await auditLog(supabase, userId, "RECOVERY_CODE_USED", ip, userAgent, {});

      return new Response(JSON.stringify({
        success: true,
        message: "Recovery code accepted. You are now signed in.",
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ============ REGENERATE_RECOVERY_CODES ============
    if (opAction === "regenerate_recovery_codes") {
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return new Response(JSON.stringify({ error: "Authentication required" }), {
          status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const userClient = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_ANON_KEY")!,
        { global: { headers: { Authorization: authHeader } } },
      );

      const { data: { user }, error: authErr } = await userClient.auth.getUser();
      if (authErr || !user) {
        return new Response(JSON.stringify({ error: "Invalid session" }), {
          status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Check 2FA is enabled
      const { data: settings } = await supabase
        .from("user_2fa_settings")
        .select("two_factor_enabled")
        .eq("user_id", user.id)
        .maybeSingle();

      if (!settings || !settings.two_factor_enabled) {
        return new Response(JSON.stringify({ error: "2FA is not enabled" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Generate new recovery codes
      const recoveryCodes: string[] = [];
      const recoveryHashes: string[] = [];
      for (let i = 0; i < 10; i++) {
        const code = generateRecoveryCode();
        recoveryCodes.push(code);
        recoveryHashes.push(await hashOtp(supabase, code));
      }

      // Delete old and insert new
      await supabase.from("two_factor_recovery_codes").delete().eq("user_id", user.id);
      const recoveryRows = recoveryHashes.map(hash => ({ user_id: user.id, code_hash: hash }));
      await supabase.from("two_factor_recovery_codes").insert(recoveryRows);

      await supabase
        .from("user_2fa_settings")
        .update({ recovery_codes_generated_at: new Date().toISOString() })
        .eq("user_id", user.id);

      await auditLog(supabase, user.id, "RECOVERY_CODES_REGENERATED", ip, userAgent, {});

      return new Response(JSON.stringify({
        success: true,
        recoveryCodes,
        message: "New recovery codes generated. Previous codes are now invalid.",
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ============ GET_2FA_STATUS ============
    // Returns the authenticated user's 2FA settings and remaining recovery code count
    if (opAction === "get_status") {
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return new Response(JSON.stringify({ error: "Authentication required" }), {
          status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const userClient = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_ANON_KEY")!,
        { global: { headers: { Authorization: authHeader } } },
      );

      const { data: { user }, error: authErr } = await userClient.auth.getUser();
      if (authErr || !user) {
        return new Response(JSON.stringify({ error: "Invalid session" }), {
          status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: settings } = await supabase
        .from("user_2fa_settings")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle();

      const { data: recoveryCount } = await supabase
        .rpc("count_recovery_codes", { p_user_id: user.id });

      return new Response(JSON.stringify({
        enabled: settings?.two_factor_enabled || false,
        method: settings?.two_factor_method || null,
        phone: settings?.two_factor_phone || null,
        phoneVerified: settings?.two_factor_phone_verified || false,
        email: settings?.two_factor_email || user.email,
        emailVerified: settings?.two_factor_email_verified || false,
        recoveryCodesRemaining: recoveryCount || 0,
        recoveryCodesGeneratedAt: settings?.recovery_codes_generated_at || null,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ============ CHECK_2FA_REQUIRED ============
    // Unauthenticated endpoint: checks if a given email requires 2FA.
    // Does NOT reveal whether the email exists — returns requires_2fa: false for unknown emails.
    if (opAction === "check_required") {
      const { email } = body;
      if (!email) {
        return new Response(JSON.stringify({ requires_2fa: false }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Look up user by email
      const { data: foundUserId } = await supabase
        .rpc("get_user_id_by_email", { p_email: email.toLowerCase() });

      if (!foundUserId) {
        // Don't reveal that the email doesn't exist
        return new Response(JSON.stringify({ requires_2fa: false }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: settings } = await supabase
        .from("user_2fa_settings")
        .select("two_factor_enabled, two_factor_method")
        .eq("user_id", foundUserId)
        .maybeSingle();

      // Check if 2FA is mandatory due to any role (platform, org, or farm)
      const { data: platformRequired } = await supabase
        .rpc("is_user_2fa_required", { p_user_id: foundUserId });

      const requires2fa = settings?.two_factor_enabled || platformRequired || false;

      return new Response(JSON.stringify({
        requires_2fa: requires2fa,
        method: settings?.two_factor_method || null,
        userId: foundUserId,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    return new Response(JSON.stringify({ error: "Unknown action" }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("[auth-2fa] Error:", err instanceof Error ? err.message : "Unknown error");
    return new Response(JSON.stringify({ error: "An unexpected error occurred" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
