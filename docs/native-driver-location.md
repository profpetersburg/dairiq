# DairiQ native driver location

## Staging target

- App ID / iOS bundle ID: `com.ecodrops.dairiq`
- App name: `DairiQ`
- Staging web application: https://profpetersburg-dairi-f71x.bolt.host/
- Production is intentionally not configured or targeted by this branch.

## Important architecture constraint

DairiQ is a server-rendered Next.js application. The native wrapper must load the hosted staging application; it must not switch the web application to static export. The Capacitor `server.url` in `capacitor.config.ts` is staging-only and must be replaced through a separate, explicitly approved release process before any production mobile build.

## Background-location requirements

The native implementation must:

1. Preserve the existing browser/PWA GPS flow as the web fallback.
2. Start native tracking only after a driver explicitly grants location permission and enables availability, or while an accepted delivery remains active.
3. Stop tracking when the driver goes off duty and no active delivery requires tracking; sign-out must stop the service.
4. Show a persistent Android foreground-service notification while background tracking is active.
5. Request Android background location only after foreground permission, with clear in-app explanation.
6. Configure iOS location usage descriptions and the Location background mode; request Always permission only when the driver enables the feature.
7. Reuse the existing authenticated driver location/presence write path. Never expose a service-role key in the app.
8. Handle expired sessions, offline buffering, retries, stale fixes, and duplicate/out-of-order coordinates.
9. Keep collection to the minimum needed for dispatch and active deliveries; do not track drivers who are off duty.
10. Add device tests for screen lock, app backgrounding, force-stop/restart, loss of network, permission denial/revocation, low battery, and sign-out.

## Delivery note

A Capacitor configuration file alone does not provide native background tracking. The Android and iOS projects, compatible Capacitor runtime, background-geolocation plugin, native permission declarations, authenticated native upload path, and device validation must be added before this can be considered operational. In particular, do not rely on background WebView JavaScript fetch calls for sustained uploads: mobile operating systems throttle or suspend WebView execution.

## Build sequence

- Install a mutually compatible Capacitor CLI/core/platform set and the community background-geolocation plugin; update the lockfile using npm, not by hand.
- Generate Android and iOS projects with Capacitor and commit the generated native project files.
- Implement a platform adapter guarded by `Capacitor.isNativePlatform()`; retain current browser GPS behavior.
- Use native HTTP/background execution for reliable authenticated location uploads while the WebView is suspended.
- Add privacy disclosures and explicit driver controls before enabling tracking.
- Run Android and iOS builds, then test on physical devices with the screen locked.
- Keep all work on this feature branch and merge to `staging` only after checks and review. No production release is included.
