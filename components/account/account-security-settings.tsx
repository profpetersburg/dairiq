'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { AlertTriangle, CheckCircle2, KeyRound, Loader2, LogOut, Mail, MessageSquare, RefreshCw, Settings, ShieldCheck, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import { usePreferences } from '@/lib/preferences-context';
import { validatePassword, passwordRules, passwordStrength } from '@/lib/password-rules';
import { cn } from '@/lib/utils';

/** Shared authentication controls; driver mode changes presentation, not the security contract. */
export function AccountSecuritySettings({onSignOut,driverStyle=false}:{onSignOut:()=>void|Promise<void>;driverStyle?:boolean}) {
  const {user,twoFactorRequired}=useAuth();
  const {t}=usePreferences();
  // 2FA state
  const [twoFactorStatus, setTwoFactorStatus] = useState<any>(null);
  const [twoFALoading, setTwoFALoading] = useState(false);
  const [twoFAError, setTwoFAError] = useState('');
  const [twoFAMessage, setTwoFAMessage] = useState('');
  const [twoFAStep, setTwoFAStep] = useState<'idle' | 'enrolling' | 'verify' | 'recovery' | 'disabling' | 'changing' | 'regenerating' | null>(null);
  const [twoFAMethod, setTwoFAMethod] = useState<'sms' | 'email'>('email');
  const [twoFAPhone, setTwoFAPhone] = useState('');
  const [twoFAChallengeId, setTwoFAChallengeId] = useState<string | null>(null);
  const [twoFAOtp, setTwoFAOtp] = useState('');
  const [twoFARecoveryCodes, setTwoFARecoveryCodes] = useState<string[]>([]);
  const [twoFADisablePassword, setTwoFADisablePassword] = useState('');
  const [twoFAChangeNewMethod, setTwoFAChangeNewMethod] = useState<'sms' | 'email'>('email');
  const [twoFAChangePhone, setTwoFAChangePhone] = useState('');
  const [twoFAResendSeconds, setTwoFAResendSeconds] = useState(0);
  const twoFATimerRef = useRef<NodeJS.Timeout | null>(null);
  // Fetch 2FA status
  const fetchTwoFactorStatus = useCallback(async () => {
    if (!user) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/auth-2fa`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`,
          'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
        },
        body: JSON.stringify({ action: 'get_status' }),
      });
      const result = await response.json();
      setTwoFactorStatus(result);
      if (result.method) setTwoFAMethod(result.method);
      if (result.phone) setTwoFAPhone(result.phone);
    } catch {}
  }, [user]);

  useEffect(() => {
    fetchTwoFactorStatus();
  }, [fetchTwoFactorStatus]);

  // 2FA resend timer
  useEffect(() => {
    if (twoFAResendSeconds <= 0) return;
    twoFATimerRef.current = setInterval(() => {
      setTwoFAResendSeconds((s) => Math.max(0, s - 1));
    }, 1000);
    return () => { if (twoFATimerRef.current) clearInterval(twoFATimerRef.current); };
  }, [twoFAResendSeconds]);

  // 2FA helper: request OTP
  const requestTwoFAOtp = async (purpose: string, channel?: string, phone?: string, email?: string) => {
    setTwoFAError('');
    setTwoFAMessage('');
    if (!user) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/auth-2fa`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`,
          'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
        },
        body: JSON.stringify({
          action: 'request_otp',
          userId: user.id,
          channel: channel || twoFAMethod,
          purpose,
          phone: phone || undefined,
          email: email || undefined,
        }),
      });
      const result = await response.json();
      if (result.error) {
        setTwoFAError(result.error);
        return false;
      }
      setTwoFAChallengeId(result.challengeId);
      setTwoFAMessage(result.message || t('settings.err.codeSent'));
      setTwoFAResendSeconds(60);
      return true;
    } catch (e: any) {
      setTwoFAError(e.message || t('settings.err.sendFailed'));
      return false;
    }
  };

  // 2FA: start enrollment
  const handleStartEnroll = () => {
    setTwoFAStep('enrolling');
    setTwoFAError('');
    setTwoFAMessage('');
    setTwoFAOtp('');
    setTwoFARecoveryCodes([]);
  };

  // 2FA: send OTP for enrollment
  const handleSendEnrollOtp = async () => {
    if (twoFAMethod === 'sms' && !twoFAPhone.trim()) {
      setTwoFAError(t('settings.err.enterPhone'));
      return;
    }
    const sent = await requestTwoFAOtp('enable', twoFAMethod, twoFAPhone, user?.email);
    if (sent) setTwoFAStep('verify');
  };

  // 2FA: verify enrollment OTP
  const handleVerifyEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!twoFAChallengeId || twoFAOtp.length !== 6) return;
    setTwoFALoading(true);
    setTwoFAError('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/auth-2fa`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`,
          'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
        },
        body: JSON.stringify({
          action: 'enable_2fa',
          challengeId: twoFAChallengeId,
          otp: twoFAOtp,
          method: twoFAMethod,
          phone: twoFAPhone || undefined,
          email: user?.email,
        }),
      });
      const result = await response.json();
      if (result.error) {
        setTwoFAError(result.error);
      } else if (result.success) {
        setTwoFARecoveryCodes(result.recoveryCodes || []);
        setTwoFAStep('recovery');
        setTwoFAMessage(t('settings.err.enabled'));
        await fetchTwoFactorStatus();
      }
    } catch (e: any) {
      setTwoFAError(e.message || t('settings.err.verifyFailed'));
    }
    setTwoFALoading(false);
  };

  // 2FA: start disable
  const handleStartDisable = () => {
    setTwoFAStep('disabling');
    setTwoFAError('');
    setTwoFAMessage('');
    setTwoFAOtp('');
    setTwoFADisablePassword('');
    requestTwoFAOtp('disable', twoFAMethod, undefined, user?.email);
  };

  // 2FA: confirm disable
  const handleConfirmDisable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!twoFAChallengeId || !twoFAOtp || !twoFADisablePassword) return;
    setTwoFALoading(true);
    setTwoFAError('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/auth-2fa`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`,
          'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
        },
        body: JSON.stringify({
          action: 'disable_2fa',
          challengeId: twoFAChallengeId,
          otp: twoFAOtp,
          password: twoFADisablePassword,
        }),
      });
      const result = await response.json();
      if (result.error) {
        setTwoFAError(result.error);
      } else if (result.success) {
        setTwoFAStep(null);
        setTwoFAMessage(t('settings.err.disabledMsg'));
        await fetchTwoFactorStatus();
      }
    } catch (e: any) {
      setTwoFAError(e.message || t('settings.err.disableFailed'));
    }
    setTwoFALoading(false);
  };

  // 2FA: start change method
  const handleStartChangeMethod = () => {
    setTwoFAStep('changing');
    setTwoFAError('');
    setTwoFAMessage('');
    setTwoFAOtp('');
    setTwoFAChangeNewMethod(twoFAMethod === 'sms' ? 'email' : 'sms');
    setTwoFAChangePhone('');
    requestTwoFAOtp('change_method', twoFAMethod, undefined, user?.email);
  };

  // 2FA: confirm change method
  const handleConfirmChangeMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!twoFAChallengeId || !twoFAOtp) return;
    if (twoFAChangeNewMethod === 'sms' && !twoFAChangePhone.trim()) {
      setTwoFAError(t('settings.err.enterNewPhone'));
      return;
    }
    setTwoFALoading(true);
    setTwoFAError('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/auth-2fa`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`,
          'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
        },
        body: JSON.stringify({
          action: 'change_method',
          challengeId: twoFAChallengeId,
          otp: twoFAOtp,
          newMethod: twoFAChangeNewMethod,
          phone: twoFAChangePhone || undefined,
          email: user?.email,
        }),
      });
      const result = await response.json();
      if (result.error) {
        setTwoFAError(result.error);
      } else if (result.success) {
        setTwoFAStep(null);
        setTwoFAMessage(result.message || t('settings.err.methodChanged'));
        await fetchTwoFactorStatus();
      }
    } catch (e: any) {
      setTwoFAError(e.message || t('settings.err.changeFailed'));
    }
    setTwoFALoading(false);
  };

  // 2FA: regenerate recovery codes
  const handleRegenerateRecoveryCodes = async () => {
    setTwoFALoading(true);
    setTwoFAError('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/auth-2fa`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`,
          'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
        },
        body: JSON.stringify({ action: 'regenerate_recovery_codes' }),
      });
      const result = await response.json();
      if (result.error) {
        setTwoFAError(result.error);
      } else if (result.success) {
        setTwoFARecoveryCodes(result.recoveryCodes || []);
        setTwoFAStep('recovery');
        await fetchTwoFactorStatus();
      }
    } catch (e: any) {
      setTwoFAError(e.message || t('settings.err.regenFailed'));
    }
    setTwoFALoading(false);
  };

  return (<>
      {/* Two-Factor Authentication */}
      <Card className={driverStyle ? "rounded-[1.25rem] shadow-sm" : undefined}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
            {t('settings.twofa.title')}
          </CardTitle>
          <CardDescription>{t('settings.twofa.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {twoFAError && (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2">
              <AlertTriangle className="h-4 w-4 text-destructive shrink-0" />
              <p className="text-sm text-destructive">{twoFAError}</p>
            </div>
          )}
          {twoFAMessage && !twoFAError && (
            <p className="text-sm text-success bg-success/10 rounded-lg px-3 py-2">{twoFAMessage}</p>
          )}

          {/* Status display */}
          {!twoFAStep && (
            <>
              {/* Mandatory 2FA notice */}
              {twoFactorRequired && !twoFactorStatus?.enabled && (
                <div className="flex items-start gap-3 rounded-lg border border-warning/30 bg-warning/5 p-3">
                  <ShieldCheck className="h-5 w-5 text-warning shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-medium text-warning">{t('settings.twofa.requiredTitle')}</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {t('settings.twofa.requiredBody')}
                    </p>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between rounded-lg border border-border p-3">
                <div className="flex items-center gap-3">
                  {twoFactorStatus?.enabled ? (
                    <CheckCircle2 className="h-5 w-5 text-success" />
                  ) : (
                    <XCircle className="h-5 w-5 text-muted-foreground" />
                  )}
                  <div>
                    <p className="font-medium">{twoFactorStatus?.enabled ? t('settings.twofa.enabled') : t('settings.twofa.disabled')}</p>
                    <p className="text-xs text-muted-foreground">
                      {twoFactorStatus?.enabled
                        ? t('settings.twofa.methodLine', { method: twoFactorStatus.method === 'sms' ? 'SMS' : t('settings.twofa.methodEmail') })
                        : t('settings.twofa.protectHint')}
                    </p>
                  </div>
                </div>
                {twoFactorStatus?.enabled ? (
                  <Badge variant="default" className="text-xs">{t('settings.twofa.active')}</Badge>
                ) : (
                  <Badge variant="secondary" className="text-xs">{t('settings.twofa.off')}</Badge>
                )}
              </div>

              {twoFactorStatus?.enabled ? (
                <div className="space-y-2">
                  {twoFactorStatus.method === 'sms' && twoFactorStatus.phone && (
                    <div className="flex items-center gap-2 text-sm">
                      <MessageSquare className="h-4 w-4 text-muted-foreground" />
                      <span className="text-muted-foreground">{t('settings.twofa.phone')}</span>
                      <span className="font-medium">{twoFactorStatus.phone}</span>
                    </div>
                  )}
                  {twoFactorStatus.method === 'email' && twoFactorStatus.email && (
                    <div className="flex items-center gap-2 text-sm">
                      <Mail className="h-4 w-4 text-muted-foreground" />
                      <span className="text-muted-foreground">{t('settings.twofa.email')}</span>
                      <span className="font-medium">{twoFactorStatus.email}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-2 text-sm">
                    <KeyRound className="h-4 w-4 text-muted-foreground" />
                    <span className="text-muted-foreground">{t('settings.twofa.recoveryRemaining')}</span>
                    <span className="font-medium">{twoFactorStatus?.recoveryCodesRemaining ?? 0}</span>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-2">
                    <Button size="sm" variant="outline" onClick={handleStartChangeMethod}>
                      {t('settings.twofa.changeMethod')}
                    </Button>
                    <Button size="sm" variant="outline" onClick={handleRegenerateRecoveryCodes} disabled={twoFALoading}>
                      {twoFALoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5 mr-1" />}
                      {t('settings.twofa.regenerate')}
                    </Button>
                    <Button size="sm" variant="destructive" onClick={handleStartDisable}>
                      {t('settings.twofa.disable')}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button onClick={handleStartEnroll} className="w-full">
                  <ShieldCheck className="h-4 w-4 mr-1.5" />
                  {t('settings.twofa.enable')}
                </Button>
              )}
            </>
          )}

          {/* Enrollment step 1: choose method */}
          {twoFAStep === 'enrolling' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>{t('settings.twofa.chooseMethod')}</Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setTwoFAMethod('email')}
                    className={cn(
                      'flex items-center gap-2 rounded-lg border p-3 text-left transition-colors',
                      twoFAMethod === 'email' ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50',
                    )}
                  >
                    <Mail className="h-4 w-4" />
                    <div>
                      <p className="text-sm font-medium">{t('settings.twofa.methodEmail')}</p>
                      <p className="text-xs text-muted-foreground">{user?.email}</p>
                    </div>
                  </button>
                  <button
                    onClick={() => setTwoFAMethod('sms')}
                    className={cn(
                      'flex items-center gap-2 rounded-lg border p-3 text-left transition-colors',
                      twoFAMethod === 'sms' ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50',
                    )}
                  >
                    <MessageSquare className="h-4 w-4" />
                    <div>
                      <p className="text-sm font-medium">SMS</p>
                      <p className="text-xs text-muted-foreground">{t('settings.twofa.smsEnterPhone')}</p>
                    </div>
                  </button>
                </div>
              </div>

              {twoFAMethod === 'sms' && (
                <div className="space-y-2">
                  <Label htmlFor="2fa-phone">{t('settings.twofa.phoneLabel')}</Label>
                  <Input
                    id="2fa-phone"
                    value={twoFAPhone}
                    onChange={(e) => setTwoFAPhone(e.target.value)}
                    placeholder="0712345678"
                  />
                </div>
              )}

              <div className="flex gap-2">
                <Button variant="outline" onClick={() => { setTwoFAStep(null); setTwoFAError(''); }} className="flex-1">{t('common.cancel')}</Button>
                <Button onClick={handleSendEnrollOtp} className="flex-1">{t('settings.twofa.sendCode')}</Button>
              </div>
            </div>
          )}

          {/* Enrollment step 2: verify OTP */}
          {twoFAStep === 'verify' && (
            <form onSubmit={handleVerifyEnroll} className="space-y-4">
              <p className="text-sm text-muted-foreground">
                {twoFAMethod === 'sms'
                  ? t('settings.twofa.enterCodePhone', { phone: twoFAPhone })
                  : t('settings.twofa.enterCodeEmail', { email: user?.email || '' })}
              </p>
              <Input
                type="text"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                placeholder="______"
                value={twoFAOtp}
                onChange={(e) => setTwoFAOtp(e.target.value.replace(/\D/g, ''))}
                required
                className="text-center text-2xl tracking-[0.5em] font-bold"
                autoComplete="one-time-code"
              />
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => { setTwoFAStep('enrolling'); setTwoFAError(''); }} className="flex-1">{t('settings.twofa.back')}</Button>
                <Button type="submit" disabled={twoFALoading || twoFAOtp.length !== 6} className="flex-1">
                  {twoFALoading ? <Loader2 className="h-4 w-4 animate-spin" /> : t('settings.twofa.verifyEnable')}
                </Button>
              </div>
            </form>
          )}

          {/* Enrollment step 3: recovery codes */}
          {twoFAStep === 'recovery' && twoFARecoveryCodes.length > 0 && (
            <div className="space-y-4">
              <div className="rounded-lg border border-warning/20 bg-warning/5 p-3">
                <p className="text-sm font-medium text-warning">{t('settings.twofa.saveCodesTitle')}</p>
                <p className="text-xs text-muted-foreground mt-1">
                  {t('settings.twofa.saveCodesBody')}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {twoFARecoveryCodes.map((code, i) => (
                  <div key={i} className="rounded-lg border border-border bg-muted/50 px-3 py-2 text-center font-mono text-sm font-medium">
                    {code}
                  </div>
                ))}
              </div>
              <Button onClick={() => { setTwoFAStep(null); setTwoFARecoveryCodes([]); setTwoFAOtp(''); }} className="w-full">
                {t('settings.twofa.savedCodes')}
              </Button>
            </div>
          )}

          {/* Disable 2FA */}
          {twoFAStep === 'disabling' && (
            <form onSubmit={handleConfirmDisable} className="space-y-4">
              <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-3">
                <p className="text-sm font-medium text-destructive">{t('settings.twofa.disableConfirmTitle')}</p>
                <p className="text-xs text-muted-foreground mt-1">{t('settings.twofa.disableConfirmBody')}</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="disable-password">{t('settings.twofa.currentPassword')}</Label>
                <Input
                  id="disable-password"
                  type="password"
                  value={twoFADisablePassword}
                  onChange={(e) => setTwoFADisablePassword(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="disable-otp">{t('settings.twofa.verificationCode')}</Label>
                <Input
                  id="disable-otp"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  placeholder="______"
                  value={twoFAOtp}
                  onChange={(e) => setTwoFAOtp(e.target.value.replace(/\D/g, ''))}
                  required
                  className="text-center text-2xl tracking-[0.5em] font-bold"
                  autoComplete="one-time-code"
                />
                <button
                  type="button"
                  onClick={() => requestTwoFAOtp('disable')}
                  disabled={twoFAResendSeconds > 0}
                  className="text-xs text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
                >
                  {twoFAResendSeconds > 0 ? t('settings.twofa.resendIn', { seconds: twoFAResendSeconds }) : t('settings.twofa.resendCode')}
                </button>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => { setTwoFAStep(null); setTwoFAError(''); setTwoFAOtp(''); setTwoFADisablePassword(''); }} className="flex-1">{t('common.cancel')}</Button>
                <Button type="submit" variant="destructive" disabled={twoFALoading || !twoFAOtp || !twoFADisablePassword} className="flex-1">
                  {twoFALoading ? <Loader2 className="h-4 w-4 animate-spin" /> : t('settings.twofa.confirmDisable')}
                </Button>
              </div>
            </form>
          )}

          {/* Change method */}
          {twoFAStep === 'changing' && (
            <form onSubmit={handleConfirmChangeMethod} className="space-y-4">
              <p className="text-sm text-muted-foreground">
                {t('settings.twofa.changeSentHint', { method: twoFAMethod === 'sms' ? 'SMS' : t('settings.twofa.methodEmail') })}
              </p>
              <div className="space-y-2">
                <Label htmlFor="change-otp">{t('settings.twofa.currentCode')}</Label>
                <Input
                  id="change-otp"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  placeholder="______"
                  value={twoFAOtp}
                  onChange={(e) => setTwoFAOtp(e.target.value.replace(/\D/g, ''))}
                  required
                  className="text-center text-2xl tracking-[0.5em] font-bold"
                  autoComplete="one-time-code"
                />
              </div>
              <div className="space-y-2">
                <Label>{t('settings.twofa.newMethod')}</Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTwoFAChangeNewMethod('email')}
                    className={cn(
                      'flex items-center gap-2 rounded-lg border p-3 text-left transition-colors',
                      twoFAChangeNewMethod === 'email' ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50',
                    )}
                  >
                    <Mail className="h-4 w-4" />
                    <span className="text-sm font-medium">{t('settings.twofa.methodEmail')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTwoFAChangeNewMethod('sms')}
                    className={cn(
                      'flex items-center gap-2 rounded-lg border p-3 text-left transition-colors',
                      twoFAChangeNewMethod === 'sms' ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50',
                    )}
                  >
                    <MessageSquare className="h-4 w-4" />
                    <span className="text-sm font-medium">SMS</span>
                  </button>
                </div>
              </div>
              {twoFAChangeNewMethod === 'sms' && (
                <div className="space-y-2">
                  <Label htmlFor="change-phone">{t('settings.twofa.newPhone')}</Label>
                  <Input
                    id="change-phone"
                    value={twoFAChangePhone}
                    onChange={(e) => setTwoFAChangePhone(e.target.value)}
                    placeholder="0712345678"
                    required
                  />
                </div>
              )}
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => { setTwoFAStep(null); setTwoFAError(''); setTwoFAOtp(''); }} className="flex-1">{t('common.cancel')}</Button>
                <Button type="submit" disabled={twoFALoading || twoFAOtp.length !== 6} className="flex-1">
                  {twoFALoading ? <Loader2 className="h-4 w-4 animate-spin" /> : t('settings.twofa.confirmChange')}
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>

      {/* Account */}
      <Card className={driverStyle ? "rounded-[1.25rem] shadow-sm" : undefined}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Settings className="h-5 w-5 text-primary" />
            {t('settings.account.title')}
          </CardTitle>
          <CardDescription>{t('settings.account.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">{t('settings.account.email')}</span>
            <span className="font-medium break-all text-right">{user?.email}</span>
          </div>
          <ChangePasswordSection />
          <Button variant="outline" onClick={onSignOut} className="w-full">
            <LogOut className="h-4 w-4 mr-1.5" />
            {t('settings.account.signOut')}
          </Button>
        </CardContent>
      </Card>
  </>);
}

function ChangePasswordSection() {
  const { t } = usePreferences();
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const handleChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess(false);
    const ruleError = validatePassword(newPassword);
    if (ruleError) { setError(ruleError); return; }
    if (newPassword !== confirmNewPassword) { setError(t('settings.err.passwordsMismatch')); return; }
    setLoading(true);
    const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
    if (updateError) {
      setError(updateError.message);
      setLoading(false);
      return;
    }
    setSuccess(true);
    setNewPassword('');
    setConfirmNewPassword('');
    setLoading(false);
  };

  return (
    <div className="space-y-3 rounded-lg border border-border p-4">
      <div className="flex items-center gap-2">
        <KeyRound className="h-4 w-4 text-muted-foreground" />
        <span className="text-sm font-medium">{t('settings.account.changePassword')}</span>
      </div>
      {success && (
        <div className="flex items-center gap-2 text-xs text-success bg-success/10 rounded-lg px-3 py-2">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          {t('settings.account.passwordUpdated')}
        </div>
      )}
      <form onSubmit={handleChange} className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="settings-new-password" className="text-xs">{t('settings.account.newPassword')}</Label>
          <Input
            id="settings-new-password"
            type="password"
            placeholder="••••••••"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            disabled={loading}
            required
          />
          {newPassword && (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center gap-2">
                <div className="flex-1 h-1 rounded-full bg-muted overflow-hidden">
                  <div className={`h-full rounded-full transition-all ${passwordStrength(newPassword).color}`} style={{ width: `${(passwordStrength(newPassword).score / 5) * 100}%` }} />
                </div>
                <span className="text-xs text-muted-foreground shrink-0">{passwordStrength(newPassword).label}</span>
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                {passwordRules.map((rule) => {
                  const passed = rule.test(newPassword);
                  return (
                    <span key={rule.label} className={`flex items-center gap-0.5 text-xs ${passed ? 'text-success' : 'text-muted-foreground'}`}>
                      {passed ? <CheckCircle2 className="h-2.5 w-2.5 shrink-0" /> : <AlertTriangle className="h-2.5 w-2.5 shrink-0 opacity-40" />}
                      {rule.label}
                    </span>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="settings-confirm-password" className="text-xs">{t('settings.account.confirmPassword')}</Label>
          <Input
            id="settings-confirm-password"
            type="password"
            placeholder="•••••••••"
            value={confirmNewPassword}
            onChange={(e) => setConfirmNewPassword(e.target.value)}
            disabled={loading}
            required
          />
        </div>
        {error && <p className="text-xs text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
        <Button type="submit" size="sm" disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : t('settings.account.updatePassword')}
        </Button>
      </form>
    </div>
  );
}
