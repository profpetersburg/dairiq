import test from 'node:test';
import assert from 'node:assert/strict';
import {contactPhoneHref,normaliseContactPhone,mapDriverQueueContacts} from '../../lib/marketplace-phone.ts';
test('phone links accept local and international contact numbers, including spaced ones',()=>{
  assert.equal(contactPhoneHref('0700 123 456'),'tel:0700123456');
  assert.equal(contactPhoneHref('+254 (700) 123-456'),'tel:+254700123456');
});
test('missing, malformed or dangerous contacts do not produce phone links',()=>{
  for(const value of [null,undefined,'','   ','<script>','+','++254700123456','tel:0700123456','*123#','0700123456;ext=1','123','1234567890123456','0700123456\n;foo']) {
    assert.equal(normaliseContactPhone(value),null);
    assert.equal(contactPhoneHref(value),null);
  }
});
test('legacy jobs label the existing number as supplier only; explicit contacts remain separate',()=>{
  assert.deepEqual(mapDriverQueueContacts({recipient_phone:'0700123456'}),{supplier_phone:'0700123456',recipient_phone:null});
  assert.deepEqual(mapDriverQueueContacts({supplier_phone:'0700123456',recipient_phone:'+254711123456'}),{supplier_phone:'0700123456',recipient_phone:'+254711123456'});
  assert.deepEqual(mapDriverQueueContacts({supplier_phone:null,recipient_phone:'0711123456'}),{supplier_phone:null,recipient_phone:'0711123456'});
});
