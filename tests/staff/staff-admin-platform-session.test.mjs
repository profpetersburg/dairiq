import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('Super Admin uses only native AAL2 or the private server-verified exact session proof',()=>{
 const sql=read('supabase/migrations/20261224112134_staff_admin_verified_platform_session.sql');
 assert.match(sql,/valid_platform_admin_session\(actor,sid::uuid\)/);
 assert.match(sql,/auth.jwt\(\)->>'aal'='aal2'/);
 assert.match(sql,/p.session_id=sid::uuid AND p.user_id=actor AND p.expires_at>now\(\)/);
 assert.match(sql,/REFERENCES public.two_factor_session_verifications\(id\) ON DELETE CASCADE/);
 assert.match(sql,/REVOKE ALL ON FUNCTION public.staff_admin_bind_platform_challenge.*FROM PUBLIC,anon,authenticated,service_role/);
 assert.match(sql,/GRANT EXECUTE ON FUNCTION public.staff_admin_verify_platform_challenge\(.*\) TO service_role/);
});
test('administrator OTP request and verification bind the trusted bearer and use only verified destinations',()=>{
 const edge=read('supabase/functions/auth-2fa/index.ts');
 assert.match(edge,/supabase.auth.getUser\(token\)/);
 assert.match(edge,/payload.sub!==data.user.id/);
 assert.match(edge,/sessionId:payload.session_id/);
 assert.match(edge,/staff_admin_bind_platform_challenge/);
 assert.match(edge,/p_session:admin.sessionId/);
 assert.match(edge,/destination=adminIdentity.confirmedEmail/);
 assert.match(edge,/adminSettings.two_factor_phone===adminIdentity.confirmedPhone/);
 assert.match(edge,/data.user.phone_confirmed_at/);
 const page=read('app/app/verify-2fa/page.tsx');
 assert.match(page,/authSessionId/);assert.match(page,/readLoginChallenge\(cacheKey\)/);assert.match(page,/result\?\.success\|\|!result\?\.challengeId/);
});
