function hex(bytes: Uint8Array): string { return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join(""); }
function constantTimeHexEqual(expected: string, received: string): boolean {
  if (!/^[0-9a-f]{128}$/i.test(expected) || !/^[0-9a-f]{128}$/i.test(received)) return false;
  let difference = 0;
  const normalized = received.toLowerCase();
  for (let i = 0; i < 128; i++) difference |= expected.charCodeAt(i) ^ normalized.charCodeAt(i);
  return difference === 0;
}
async function hmacSha512(secret: string, message: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, message)));
}
export async function verifyNewSignature(rawBody: Uint8Array, header: string, secret: string): Promise<boolean> {
  const parts = header.split(",").map((part) => part.trim());
  const timestampPart = parts.find((part) => part.startsWith("t="));
  if (!timestampPart) return false;
  const timestamp = Number(timestampPart.slice(2));
  if (!Number.isInteger(timestamp) || Math.abs(Math.floor(Date.now() / 1000) - timestamp) > 300) return false;
  const signatures = parts.filter((part) => part.startsWith("v1=")).map((part) => {
    const value = part.slice(3);
    const separator = value.indexOf(":");
    return separator < 0 ? "" : value.slice(separator + 1);
  }).filter(Boolean);
  if (!signatures.length) return false;
  const prefix = new TextEncoder().encode(timestamp + ".");
  const signedPayload = new Uint8Array(prefix.length + rawBody.length);
  signedPayload.set(prefix, 0);
  signedPayload.set(rawBody, prefix.length);
  const expected = await hmacSha512(secret, signedPayload);
  return signatures.some((signature) => constantTimeHexEqual(expected, signature));
}
export async function verifyLegacySignature(rawBody: Uint8Array, signature: string | null, secret: string): Promise<boolean> {
  if (!signature || !/^[0-9a-f]{128}$/i.test(signature)) return false;
  return constantTimeHexEqual(await hmacSha512(secret, rawBody), signature);
}

/** Preserve deployed signing precedence; never fall back to a bad modern signature. */
export async function verifyWebhookSignature(rawBody:Uint8Array,modern:string|null,legacy:string|null,apiKey:string|null|undefined,webhookKey:string|null|undefined):Promise<boolean>{
  if(modern&&webhookKey)return verifyNewSignature(rawBody,modern,webhookKey);
  return !!apiKey&&await verifyLegacySignature(rawBody,legacy,apiKey);
}
/** Only a dedicated test signing secret, or the existing webhook secret when
 * the existing API key is itself the selected guarded staging test key. */
export function pilotWebhookKey(testKey:string,ordinaryKey:string|undefined,ordinaryWebhookKey:string|undefined,dedicatedTestWebhookKey:string|undefined):string|undefined{
 return dedicatedTestWebhookKey || (testKey===ordinaryKey ? ordinaryWebhookKey : undefined);
}
