import assert from 'node:assert/strict';
import test from 'node:test';
import { authenticatorQrDataUrl } from '../../lib/staff-authenticator-qr.ts';

test('renders Supabase SVG data URLs locally', () => {
  const data = 'data:image/svg+xml;utf-8,%3Csvg%3E%3C/svg%3E';
  assert.equal(authenticatorQrDataUrl(data), data);
});

test('encodes raw SVG provided by enrollment without network requests', () => {
  const raw = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
  assert.equal(authenticatorQrDataUrl(raw), 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(raw));
});

test('external URLs, HTML data and missing QR use the manual key fallback', () => {
  for (const value of ['', 'https://example.invalid/qr', 'data:text/html,<svg>', 'javascript:alert(1)']) {
    assert.equal(authenticatorQrDataUrl(value), '');
  }
});
