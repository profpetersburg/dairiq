import test from 'node:test';
import assert from 'node:assert/strict';
import { DOCUMENT_TYPES, MAX_DOCUMENT_BYTES, acceptedTypes, isRequired, latestDocuments, submittedAfterReview, validateDocument, documentExtension } from '../../components/driver/document-rules.ts';
test('all six existing document kinds are available, bicycle licence and logbook optional',()=>{
 assert.equal(DOCUMENT_TYPES.length,6);
 assert.equal(isRequired('driving-licence','BICYCLE'),false);
 assert.equal(isRequired('vehicle-logbook','BICYCLE'),false);
 assert.equal(isRequired('driver-selfie','BICYCLE'),true);
 assert.equal(isRequired('driving-licence','LORRY'),true);
});
test('matches private bucket MIME and size limit, photos cannot be PDF',()=>{
 assert.equal(validateDocument('national-id-front',{type:'application/pdf',size:MAX_DOCUMENT_BYTES}),null);
 assert.equal(validateDocument('driver-selfie',{type:'application/pdf',size:1}),'fileType');
 assert.equal(validateDocument('vehicle-photo',{type:'image/jpeg',size:MAX_DOCUMENT_BYTES+1}),'fileSize');
 assert.equal(validateDocument('vehicle-photo',{type:'image/jpeg',size:0}),'emptyFile');
 assert.equal(validateDocument('vehicle-photo',{type:'image/webp',size:1}),null);
 assert.equal(documentExtension('image/jpeg'),'jpg');
 assert.equal(documentExtension('text/html'),null);
 assert.deepEqual(acceptedTypes('driver-selfie'),['image/jpeg','image/png','image/webp']);
});
test('latest submission appears first without deleting previous records',()=>{
 const rows=[{id:'old',document_type:'driving-licence',created_at:'2026-01-01T00:00:00Z'},{id:'new',document_type:'driving-licence',created_at:'2026-12-01T00:00:00Z'},{id:'selfie',document_type:'driver-selfie',created_at:'2026-01-01T00:00:00Z'}];
 assert.deepEqual(latestDocuments(rows).get('driving-licence').map(d=>d.id),['new','old']);
 assert.equal(rows[0].id,'old');
 assert.equal(submittedAfterReview(rows[1].created_at,'2026-11-01T00:00:00Z'),true);
 assert.equal(submittedAfterReview(rows[0].created_at,'2026-11-01T00:00:00Z'),false);
 assert.equal(submittedAfterReview(rows[0].created_at,null),false);
});
