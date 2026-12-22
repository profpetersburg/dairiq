# Issue #216 — staff administration (staging phase 2B)

The database migration 20261222000440 was recovered verbatim from the staging
migration history. It has already been applied there; do not apply a second time.
A clean disposable database must replay it using the normal migration runner.

Super Admin > Users and security > Staff management opens the staging-only page.
The API requires the exact platform SUPER_ADMIN role, a live same-account Auth
session, and native MFA (AAL2 on both the access token and Auth session). Staff
workspace roles do not grant platform permissions.

The page can link an already verified non-platform DairiQ account to a staff
record; it generates a staff ID and unique referral code. Deactivation is
audited, revokes the referral and denies subsequent staff RPCs without deleting
customer identities or historical attribution. Changing the daily EAT session
cut-off is audited. The current default is 21:00.

This is **not** an invitation email or new-account creation flow. Role assignments
are labels only until role-scoped business APIs are implemented. Reopening or
rehiring a deactivated staff record is intentionally disallowed in this slice.
No referral links are operational, no commission rules are activated, and no
real transfers or staff invitations are initiated.

The disposable DB regression covers anonymous and non-admin denial, AAL1 and
mismatched-session rejection, duplicate provision and role escalation, audit,
deactivation, identity removal, preserved attribution, settings and revocation.
Do not run destructive fixtures against real users. Hosted E2E still requires
approved synthetic accounts, native MFA and a staging publish. Verify mobile
and desktop, account switching, every action, and non-staff login regression.
Do not promote to production.
