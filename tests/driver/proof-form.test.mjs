import test from 'node:test';
import assert from 'node:assert/strict';
import {validateProof, EMPTY, MAX_PROOF_BYTES} from '../../components/driver/proof-utils.ts';
test('name and OTP require an actual recipient name, no invented OTP verifier',()=>{
 assert.ok(validateProof(EMPTY).name);
 assert.ok(validateProof({...EMPTY,type:'OTP'}).name);
 assert.deepEqual(validateProof({...EMPTY,type:'OTP',name:'Recipient'}),{});
});
test('photo, gate note and signature each require the selected evidence',()=>{
 assert.ok(validateProof({...EMPTY,type:'PHOTO'}).photo);
 assert.ok(validateProof({...EMPTY,type:'GATE_NOTE'}).note);
 assert.ok(validateProof({...EMPTY,type:'SIGNATURE'}).signature);
 assert.deepEqual(validateProof({...EMPTY,type:'PHOTO',photo:new File(['photo'],'photo.jpg',{type:'image/jpeg'})}),{});
 assert.deepEqual(validateProof({...EMPTY,type:'GATE_NOTE',notes:'Left in safe designated place'}),{});
 assert.deepEqual(validateProof({...EMPTY,type:'SIGNATURE',sigMode:'slip',slip:new File(['pdf'],'delivery.pdf',{type:'application/pdf'})}),{});
});
test('validates optional phone, slip MIME and maximum file size',()=>{
 assert.ok(validateProof({...EMPTY,name:'Recipient',phone:'123'}).phone);
 assert.deepEqual(validateProof({...EMPTY,name:'Recipient',phone:'+254 712 345 678'}),{});
 assert.ok(validateProof({...EMPTY,type:'SIGNATURE',sigMode:'slip',slip:new File(['x'],'bad.txt',{type:'text/plain'})}).signature);
 assert.ok(validateProof({...EMPTY,type:'SIGNATURE',sigMode:'slip',slip:new File([new Uint8Array(MAX_PROOF_BYTES+1)],'big.pdf',{type:'application/pdf'})}).signature);
});
