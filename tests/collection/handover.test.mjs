import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read=path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');
test('collection has an explicit buyer code and supplier handover; delivery remains separate',()=>{
 const buyer=read('app/app/marketplace/orders/[id]/page.tsx');
 const supplier=read('app/app/supplier/orders/[id]/page.tsx');
 const panel=read('components/marketplace/collection-confirmation.tsx');
 assert.match(buyer,/order\.fulfilment_method === 'COLLECTION' && order\.status === 'DISPATCHED' && <BuyerCollectionCodePanel/);
 assert.match(buyer,/order\.fulfilment_method === 'DELIVERY' && <BuyerDeliveryCodePanel/);
 assert.match(supplier,/collection && order\.status === 'DISPATCHED' && <SupplierCollectionPanel/);
 assert.match(panel,/get_my_collection_code/);
 assert.match(panel,/verify_buyer_collection_code/);
 const staff=panel.slice(panel.indexOf('export function SupplierCollectionPanel'));
 assert.doesNotMatch(staff,/get_my_collection_code/);
 assert.match(buyer,/TIMELINE\.filter\(step => step !== 'OUT_FOR_DELIVERY'\)/);
});
test('collection uses existing worker with separate resolver and code-free link',()=>{
 const worker=read('supabase/functions/marketplace-notifications/index.ts');
 assert.match(worker,/COLLECTION_BUYER_CODE/);
 assert.match(worker,/resolve_collection_code_notification/);
 assert.match(worker,/resolve_delivery_code_notification/);
 assert.match(worker,/collection-confirmation-code/);
 assert.match(worker,/\["DELIVERY_BUYER_CODE", "COLLECTION_BUYER_CODE"\]\.includes\(row\.event_type\) && \(row\.attempts \?\? 1\) > 1/);
});
