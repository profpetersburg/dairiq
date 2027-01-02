import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { marketplaceMessages } from '../../lib/i18n/pages/marketplace.ts';
const read=path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');
test('every catalogue listing and supplier storefront exposes contact supplier',()=>{
  for (const page of ['app/app/marketplace/page.tsx','app/app/marketplace/supplier/[id]/page.tsx']) {
    const source=read(page);
    assert.match(source,/<ContactSupplierButton productId=\{p.id\} productName=\{p.name\}/);
  }
  assert.match(read('components/marketplace/contact-supplier-button.tsx'),/\/app\/marketplace\/messages\?product=/);
});
test('buyer and supplier inboxes are separate and use enquiry RPCs without an order',()=>{
  assert.match(read('app/app/marketplace/messages/page.tsx'),/role="BUYER"/);
  assert.match(read('app/app/supplier/messages/page.tsx'),/role="SUPPLIER"/);
  const api=read('lib/marketplace-enquiries.ts');
  assert.match(api,/start_marketplace_enquiry/);
  assert.match(api,/send_marketplace_enquiry_message/);
  assert.match(api,/mark_marketplace_enquiry_read/);
  assert.doesNotMatch(api,/create_marketplace_order|marketplace_payments|paystack/);
  assert.match(read('lib/app-nav.ts'),/href: '\/app\/supplier\/messages'/);
  assert.match(read('lib/app-nav.ts'),/href: '\/app\/marketplace\/messages'/);
});
test('messages use a scoped realtime subscription and retry idempotency, not polling',()=>{
  const ui=read('components/marketplace/enquiry-workspace.tsx');
  assert.match(ui,/table:'marketplace_enquiry_messages'/);
  assert.match(ui,/table:'marketplace_enquiries'/);
  assert.match(ui,/retry.current\?\.body===body/);
  assert.match(ui,/markEnquiryRead\(id,seen\)/);
  assert.doesNotMatch(ui,/setInterval/);
  assert.doesNotMatch(read('lib/use-enquiry-unread.ts'),/setInterval/);
});
test('enquiry strings and navigation labels have English and Kiswahili translations',()=>{
  for (const key of Object.keys(marketplaceMessages.en).filter(k=>k.startsWith('mp.enquiry.')||['nav.marketplaceMessages','nav.supplierMessages','desc.marketplaceMessages','desc.supplierMessages'].includes(k))) assert.ok(marketplaceMessages.sw[key],key);
});