import test from 'node:test';
import assert from 'node:assert/strict';
import {offerSeconds} from '../../components/driver/journey.ts';
test('uses actual server deadline and never falls below zero',()=>{
 const now=Date.parse('2026-12-18T09:00:00Z');const offer={response_expires_at:new Date(now+90000).toISOString()};
 assert.equal(offerSeconds(offer,now),90);
 assert.equal(offerSeconds(offer,now+89900),1);
 assert.equal(offerSeconds(offer,now+90000),0);
 assert.equal(offerSeconds(offer,now+120000),0);
 assert.equal(offerSeconds({},now),null);
});
