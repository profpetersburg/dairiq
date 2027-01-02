'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Loader2, ArrowLeft, ShieldCheck, KeyRound, RefreshCw, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Logo } from '@/components/brand/logo';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import { signupIntent, signupDestination } from '@/lib/signup-journey';
import { subscriptionReminderRequested, SUBSCRIPTION_REMINDER_PATH } from '@/lib/subscription-reminder-route';
import { usePreferences } from '@/lib/preferences-context';

type SentLoginChallenge={id:string;channel:string;sentAt:number};
const otpRequests=new Map<string,Promise<{success?:boolean;challengeId?:string;channel?:string;message?:string;error?:string}>>();
function actualSessionId(token?:string):string|null{
  try{const payload=JSON.parse(atob((token??'').split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));
    return typeof payload.session_id==='string'&&payload.session_id?payload.session_id:null;
  }catch{return null}
}
function loginCacheKey(userId:string,sessionId:string){return 'dairiq-2fa-challenge:'+userId+':'+sessionId}
function readLoginChallenge(key:string):SentLoginChallenge|null{
  try{const c=JSON.parse(sessionStorage.getItem(key)??'null');
    return c&&typeof c.id==='string'&&typeof c.channel==='string'&&Number.isFinite(c.sentAt)&&Date.now()-c.sentAt>=0&&Date.now()-c.sentAt<9*60*1000?c:null;
  }catch{return null}
}
export default function Verify2FAPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { t } = usePreferences();
  const { refreshTwoFactorStatus,session:authSession } = useAuth();
  const userId = searchParams.get('uid') || '';
  const authSessionId=authSession&&authSession.user.id===userId?actualSessionId(authSession.access_token):null;
  const cacheKey=authSessionId?loginCacheKey(userId,authSessionId):null;
  const method = searchParams.get('method') || 'email';
  const intent = signupIntent(searchParams.get('intent'));
  const reminderDestination = subscriptionReminderRequested(searchParams.get('destination'), intent);

  const [otp, setOtp] = useState('');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [resendSeconds, setResendSeconds] = useState(60);
  const [showRecovery, setShowRecovery] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const [recoveryError, setRecoveryError] = useState('');
  const [currentMethod, setCurrentMethod] = useState(method);
  const [sending, setSending] = useState(false);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // Extract session ID from JWT
  const getSessionId = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return 'unknown';
    try {
      const payload = JSON.parse(atob(session.access_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));
      return payload.jti || payload.session_id || payload.sub || 'unknown';
    } catch {
      return 'unknown';
    }
  };

  // Wait for the real signed-in session; restore only a successfully sent
  // challenge for that exact session, not a generic "sent" flag.
  useEffect(()=>{
    if(!cacheKey||!userId)return;
    const prior=readLoginChallenge(cacheKey);
    if(prior){setChallengeId(prior.id);setCurrentMethod(prior.channel);setResendSeconds(Math.max(0,60-Math.floor((Date.now()-prior.sentAt)/1000)));return;}
    void sendOtp('login');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[cacheKey,userId]);

  // Resend countdown
  useEffect(() => {
    if (resendSeconds <= 0) return;
    timerRef.current = setInterval(() => {
      setResendSeconds((s) => Math.max(0, s - 1));
    }, 1000);
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [resendSeconds]);

  const sendOtp = async (purpose: string, channel?: string) => {
    setSending(true);setError('');setMessage('');
    try {
      const {data:{session}}=await supabase.auth.getSession();
      const id=actualSessionId(session?.access_token);
      if(!session||session.user.id!==userId||!id)throw new Error('Your sign-in session is not ready. Sign in again or retry.');
      const key=loginCacheKey(userId,id);
      let request=otpRequests.get(key);
      if(!request){
        request=(async()=>{
          const response=await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/auth-2fa`,{
            method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+session.access_token,'apikey':process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY||''},
            body:JSON.stringify({action:'request_otp',userId,channel:channel||currentMethod,purpose}),
          });
          const result=await response.json();
          if(!response.ok||!result?.success||!result?.challengeId)throw new Error(result?.error||'Verification code could not be sent.');
          return result;
        })();
        otpRequests.set(key,request);
        void request.finally(()=>{if(otpRequests.get(key)===request)otpRequests.delete(key)}).catch(()=>undefined);
      }
      const result=await request;
      const latest=await supabase.auth.getSession();
      if(latest.data.session?.user.id!==userId||actualSessionId(latest.data.session?.access_token)!==id)return;
      const sent={id:result.challengeId!,channel:result.channel||channel||currentMethod,sentAt:Date.now()};
      try{sessionStorage.setItem(key,JSON.stringify(sent))}catch{}
      setChallengeId(sent.id);setCurrentMethod(sent.channel);
      setMessage(result.message||t('verify2fa.codeSentVia',{channel:sent.channel}));setResendSeconds(60);
    }catch(e:any){
      if(cacheKey)try{sessionStorage.removeItem(cacheKey)}catch{}
      setChallengeId(null);setError(e.message||t('verify2fa.sendFailed'));setResendSeconds(0);
    }finally{setSending(false)}
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otp || !challengeId) return;
    setLoading(true);
    setError('');

    try {
      const sessionId = await getSessionId();
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/auth-2fa`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`,
          'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
        },
        body: JSON.stringify({
          action: 'verify_otp',
          challengeId,
          otp,
          sessionId,
        }),
      });
      const result = await response.json();
      if (result.error) {
        setError(result.error);
      } else if (result.success) {
        if(cacheKey)try{sessionStorage.removeItem(cacheKey)}catch{}
        await refreshTwoFactorStatus();
        router.push(reminderDestination ? SUBSCRIPTION_REMINDER_PATH : signupDestination(intent));
      } else {
        setError(t('verify2fa.verifyFailed'));
      }
    } catch (e: any) {
      setError(e.message || t('verify2fa.verifyFailedShort'));
    }
    setLoading(false);
  };

  const handleRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recoveryCode) return;
    setRecoveryLoading(true);
    setRecoveryError('');

    try {
      const sessionId = await getSessionId();
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/auth-2fa`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`,
          'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
        },
        body: JSON.stringify({
          action: 'use_recovery_code',
          userId,
          recoveryCode: recoveryCode.trim(),
          sessionId,
        }),
      });
      const result = await response.json();
      if (result.error) {
        setRecoveryError(result.error);
      } else if (result.success) {
        if(cacheKey)try{sessionStorage.removeItem(cacheKey)}catch{}
        await refreshTwoFactorStatus();
        router.push(reminderDestination ? SUBSCRIPTION_REMINDER_PATH : signupDestination(intent));
      } else {
        setRecoveryError(t('verify2fa.recoveryFailed'));
      }
    } catch (e: any) {
      setRecoveryError(e.message || t('verify2fa.recoveryFailedShort'));
    }
    setRecoveryLoading(false);
  };

  const handleResend = () => {
    if (resendSeconds > 0) return;
    sendOtp('login');
  };

  const handleSwitchMethod = () => {
    const newMethod = currentMethod === 'sms' ? 'email' : 'sms';
    sendOtp('login', newMethod);
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 bg-gradient-to-br from-primary/5 via-background to-accent/5">
      <div className="w-full max-w-md">
        <Link href="/" className="mb-8 flex items-center justify-center" aria-label="DairiQ home">
          <Logo />
        </Link>

        <Card className="shadow-xl">
          <CardHeader className="text-center">
            <div className="flex justify-center mb-2">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10">
                <ShieldCheck className="h-6 w-6 text-primary" />
              </div>
            </div>
            <CardTitle className="font-display text-2xl">{t('verify2fa.title')}</CardTitle>
            <CardDescription>
              {currentMethod === 'sms' ? t('verify2fa.enterCodePhone') : t('verify2fa.enterCodeEmail')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!showRecovery ? (
              <form onSubmit={handleVerify} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="otp">{t('verify2fa.codeLabel')}</Label>
                  <Input
                    id="otp"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    placeholder="______"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                    required
                    disabled={loading}
                    className="text-center text-2xl tracking-[0.5em] font-bold"
                    autoComplete="one-time-code"
                  />
                </div>

                {error && (
                  <div className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2">
                    <AlertTriangle className="h-4 w-4 text-destructive shrink-0" />
                    <p className="text-sm text-destructive">{error}</p>
                  </div>
                )}
                {message && !error && (
                  <p className="text-sm text-success bg-success/10 rounded-lg px-3 py-2">{message}</p>
                )}

                <Button type="submit" className="w-full" disabled={loading || otp.length !== 6}>
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : t('verify2fa.verify')}
                </Button>

                <div className="flex items-center justify-between text-sm">
                  <button
                    type="button"
                    onClick={handleResend}
                    disabled={resendSeconds > 0 || sending}
                    className="text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
                  >
                    {sending ? (
                      <span className="flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" /> {t('verify2fa.sending')}</span>
                    ) : resendSeconds > 0 ? (
                      t('verify2fa.resendIn', { seconds: resendSeconds })
                    ) : (
                      <span className="flex items-center gap-1.5"><RefreshCw className="h-3.5 w-3.5" /> {t('verify2fa.resendCode')}</span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleSwitchMethod}
                    className="text-muted-foreground hover:text-foreground transition-colors"
                  >
                    {currentMethod === 'sms' ? t('verify2fa.useEmailInstead') : t('verify2fa.useSmsInstead')}
                  </button>
                </div>

                <div className="pt-2 border-t border-border">
                  <button
                    type="button"
                    onClick={() => setShowRecovery(true)}
                    className="w-full text-sm text-muted-foreground hover:text-foreground transition-colors flex items-center justify-center gap-1.5"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {t('verify2fa.useRecovery')}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleRecovery} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="recovery">{t('verify2fa.recoveryLabel')}</Label>
                  <Input
                    id="recovery"
                    type="text"
                    placeholder="XXXX-XXXX"
                    value={recoveryCode}
                    onChange={(e) => setRecoveryCode(e.target.value)}
                    required
                    disabled={recoveryLoading}
                    className="text-center text-lg tracking-wider font-mono"
                  />
                  <p className="text-xs text-muted-foreground">
                    {t('verify2fa.recoveryHint')}
                  </p>
                </div>

                {recoveryError && (
                  <div className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2">
                    <AlertTriangle className="h-4 w-4 text-destructive shrink-0" />
                    <p className="text-sm text-destructive">{recoveryError}</p>
                  </div>
                )}

                <Button type="submit" className="w-full" disabled={recoveryLoading || !recoveryCode.trim()}>
                  {recoveryLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : t('verify2fa.verifyRecovery')}
                </Button>

                <button
                  type="button"
                  onClick={() => { setShowRecovery(false); setRecoveryError(''); }}
                  className="w-full text-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                  {t('verify2fa.backToCode')}
                </button>
              </form>
            )}
          </CardContent>
        </Card>

        <div className="mt-6 text-center">
          <button
            onClick={async () => {
              // Navigate immediately: supabase.auth.signOut() can hang on a slow
              // connection, and waiting for it made this button appear dead.
              try { if(cacheKey)sessionStorage.removeItem(cacheKey);sessionStorage.setItem('dairiq-signing-out', '1'); } catch {}
              router.push('/signin');
              try { await supabase.auth.signOut(); } catch {}
              try { sessionStorage.removeItem('dairiq-signing-out'); } catch {}
            }}
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t('verify2fa.backToSignIn')}
          </button>
        </div>
      </div>
    </div>
  );
}
