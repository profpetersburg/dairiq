import assert from 'node:assert/strict';
import test from 'node:test';
import jsQR from 'jsqr';
import { buildStaffReferralLink, createStaffReferralQr, rasterizeStaffReferralQr, referralKinds } from '../../lib/staff-referral-qr.ts';

const code='QADEMO1234567890ABCDEF0123456789';
const origins=['https://dairiq.com','https://profpetersburg-dairi-f71x.bolt.host'];
const intents={any:null,farmer:'farmer',driver:'driver',vet:'veterinarian',supplier:'supplier'};

test('all referral links preserve the originating environment and map the supported account types',()=>{
  for(const origin of origins)for(const kind of referralKinds){
    const link=buildStaffReferralLink(origin,code.toLowerCase(),kind);
    const url=new URL(link);
    assert.equal(url.origin,origin);
    assert.equal(url.pathname,'/signup');
    assert.equal(url.searchParams.get('ref'),code);
    assert.equal(url.searchParams.get('intent'),intents[kind]);
    assert.deepEqual([...url.searchParams.keys()],kind==='any'?['ref']:['ref','intent']);
  }
});

test('each public QR raster decodes to the exact displayed signup URL, including staging',()=>{
  for(const origin of origins)for(const kind of referralKinds){
    const qr=createStaffReferralQr(origin,code,kind);
    assert.ok(qr);
    assert.equal(qr.size,qr.modules.length+8);
    assert.ok(qr.path.startsWith('M4 4'));
    const raster=rasterizeStaffReferralQr(qr,8);
    const decoded=jsQR(raster.data,raster.size,raster.size,{inversionAttempts:'dontInvert'});
    assert.equal(decoded?.data,qr.url,kind+' '+origin);
    assert.equal(decoded?.data,buildStaffReferralLink(origin,code,kind));
    for(let x=0;x<raster.size;x++)for(let y=0;y<32;y++){
      const i=(y*raster.size+x)*4;
      assert.equal(raster.data[i],255,'white quiet zone');
    }
  }
});

test('invalid or secret-like referral inputs cannot produce a public signup QR',()=>{
  for(const bad of ['', 'ABC', 'A/B?x=123456789', 'otpauth://totp/secret', 'a'.repeat(64)]){
    assert.equal(buildStaffReferralLink(origins[0],bad),null);
    assert.equal(createStaffReferralQr(origins[0],bad),null);
  }
  for(const origin of ['javascript:alert(1)','https://dairiq.com/path','https://u:p@dairiq.com','http://dairiq.com','https://dairiq.com/?foo=bar']){
    assert.equal(createStaffReferralQr(origin,code),null);
  }
  assert.equal(createStaffReferralQr(origins[0],code,'admin'),null);
  assert.ok(buildStaffReferralLink('http://localhost:3000',code,'vet'));
});
