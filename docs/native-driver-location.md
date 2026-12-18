# DairiQ native driver location

## Staging target

- App ID / iOS bundle ID: `com.ecodrops.dairiq`
- App name: `DairiQ`
- Staging web application: https://profpetersburg-dairi-f71x.bolt.host/
- Production is intentionally not configured or targeted by this branch.

## Important architecture constraint

DairiQ is a server-rendered Next.js application. The native wrapper must load the hosted staging application; it must not switch the web application to static export. The Capacitor `server.url` in `capacitor.config.ts` is staging-only and must be replaced through a separate, explicitly approved release process before any production mobile build.

## Implemented in this feature branch

- Capacitor 7 dependencies are pinned to 7.6.11; the community background-location plugin is pinned to 1.2.25 (the Capacitor 7-compatible release).
- Native driver tracking is started only inside the existing driver eligibility and consent checks: an accepted delivery requiring tracking, or a verified, active, available driver who has enabled tracking consent.
- The native watcher feeds the existing `recordDeliveryLocation` and `record_driver_presence_location` paths; it does not introduce a service-role key or a new location-write endpoint.
- Android notification permission is requested when native tracking starts so the foreground tracking service can display its persistent indicator.
- Capacitor HTTP is enabled to route WebView network calls through native networking when backgrounded.
- A GitHub Actions workflow generates the Android/iOS projects, applies location permission declarations, creates the lockfile, runs typecheck/lint/build and builds an Android debug APK.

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

This branch now includes the Capacitor runtime integration and a native background watcher. It is still not operationally certified until the project-generation workflow passes, Android and iOS builds are validated, and physical-device screen-lock tests confirm sustained GPS and authenticated location uploads. CapacitorHttp is enabled to avoid relying on ordinary WebView fetch throttling; validate this behavior on devices.

## Build sequence

- Verify the native project generation workflow and committed lockfile/project files.
- Confirm the platform adapter is guarded by `Capacitor.isNativePlatform()` and the browser GPS path remains intact.
- Validate native HTTP/background execution for authenticated location uploads while the WebView is suspended.
- Add privacy disclosures and explicit driver controls before enabling tracking.
- Run Android and iOS builds, then test on physical devices with the screen locked.
- Keep all work on this feature branch and merge to `staging` only after checks and review. No production release is included.
