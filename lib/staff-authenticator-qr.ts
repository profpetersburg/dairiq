/** Render only locally supplied SVG data. Never send the TOTP secret to a QR service. */
export function authenticatorQrDataUrl(value: string): string {
  if (/^data:image\/svg\+xml(?:;[^,]*)?,/i.test(value)) return value;
  if (value.trimStart().startsWith('<svg')) return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(value);
  return '';
}
