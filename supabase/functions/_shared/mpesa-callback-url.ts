/**
 * Attach the server-side callback secret only to this project's own callback.
 * An explicitly configured production proxy/override is preserved verbatim:
 * never copy the project's secret to another origin or function.
 */
export function buildMpesaCallbackUrl(
  supabaseUrl: string,
  callbackSecret?: string,
  configuredCallback?: string,
): string {
  const localCallback = new URL(supabaseUrl.replace(/\/+$/, "") + "/functions/v1/mpesa-callback");
  if (configuredCallback) {
    let override: URL;
    try {
      override = new URL(configuredCallback);
    } catch {
      // Preserve existing operator-configured routing; the provider will reject an invalid URL.
      return configuredCallback;
    }
    if (
      override.origin !== localCallback.origin ||
      override.pathname !== localCallback.pathname ||
      override.username || override.password || override.hash ||
      !callbackSecret
    ) return configuredCallback;
    override.searchParams.set("token", callbackSecret);
    return override.toString();
  }
  if (callbackSecret) localCallback.searchParams.set("token", callbackSecret);
  return localCallback.toString();
}
