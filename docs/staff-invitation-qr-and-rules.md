# Staff acquisition — recoverable invitations, TOTP QR and draft rules

Staging-only follow-up to issue #216. No commercial commission is earned or paid by this slice.

## Pending invitation visibility
- Super Admin > Platform > Users and security > Staff management > Staff directory.
- Create an invitation or use **View invitation code** on an unexpired pending row. Copy privately to the staff work email; no automated email is sent. The display clears after one minute, session changes, pagination, cancellation, or a directory refresh that no longer confirms pending status.
- New tokens remain SHA-256 verified; a separate encrypted Supabase Vault record supports explicit, audited retrieval by a live same-user AAL2 Super Admin. Codes are not in ordinary directory responses, audits, or browser persistent storage. Existing trusted service-role Vault access is unchanged.
- A legacy hash-only pending invitation is not recoverable. The **Replace legacy code** action requires confirmation, invalidates the old hash, and preserves the original expiry. Expired invites must be cancelled and reissued. No existing invitation is automatically rotated.
- Consumed and revoked invitations erase their Vault entry. Expired invitations cannot be disclosed; cancel expired invitations to remove the encrypted entry. No automatic expiry cleanup job is added.
- Both staff and administrator authenticator enrollment display Supabase's QR in a local image and the manual key; the six-digit app code is still needed to verify. No third-party QR service is used.

## Commission rules
Super Admin > Staff management > Commission rules: one percentage on a farmer's first verified paid subscription; one-time KES fixed amount and qualifying count for driver, vet and supplier. Save a new draft with a reason; the latest ten versions per type are visible. Old versions and captured snapshots remain unchanged. New draft values affect estimates immediately, not payable earnings. The current editor accepts 0.01–100% or KSh 0.01–1,000,000, and 1–1,000 partner events; farmer threshold remains 1. Concurrent stale edits fail rather than supersede silently. Full activation only; split milestones, approved rules, commercial verification, earned ledger, batches and actual payment reporting remain future slices.

## Validation
Synthetic rollback tests cover same-code retrieval, legacy replacement, admin MFA and role checks, no disclosure via directory, expiration and cancellation, terminal secret deletion, version history, validation, stale write protection, and the previous snapshot/refund calculations after an actual rule change. QR data URL tests cover local SVG and manual fallback. Hosted sign-in and camera scan should be verified on a staging test account before production release.
