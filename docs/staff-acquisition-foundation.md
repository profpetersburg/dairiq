# Staff and acquisition commissions: staging issue #216

This first release adds a private staff directory, one referral code per staff
member, a write-once attribution record, and four **draft** commission rules.
It does not add staff login, allow browser access, change any existing account
roles, grant subscription exemptions, create earnings, or initiate payouts.

Staging inventory found existing platform identities and 2FA, farm and
organisation members, and supplier/driver/vet settlement features, but no
dedicated staff referral or acquisition commission tables. Reuse the existing
Supabase Auth and 2FA flow; don't put sales or support staff into a broad
platform-admin role. Partner earnings and staff acquisition expense remain
separate.

| Acquisition | Qualification | Draft rate |
| --- | --- | --- |
| Farmer | First verified paid subscription; no renewals | 15% |
| Driver | 5 qualifying completed deliveries | KSh 500 |
| Vet | 3 qualifying paid completed consultations | KSh 1,000 |
| Supplier | 5 qualifying paid completed orders | KSh 1,500 |

Fixed amounts use KES minor units; percentage rates use basis points. Draft
rules have no engine or payout hook, and cannot be activated in this slice.

## Next implementation gates

1. Add Super Admin staff invitations and /staff/login via the existing
   authentication system. Gate server-side on active invited staff identity,
   verified session MFA, daily East Africa cut-off, and deactivation. Keep
   optional passkeys plus desktop fallback; test both. Define scoped manager,
   regional, finance, operations, support, and sales actions before exposing
   staff data. A staff role doesn't confer platform-admin privileges.
2. Connect all four onboarding flows to a server-owned referral resolver. The
   backend validates each real subject and excludes self, duplicate and test
   activity. Attribution is write-once; implement audited correction as a
   separate controlled operation without moving prior earnings. Deactivation
   blocks new referral writes without removing history.
3. Wire verified events to an idempotent qualification ledger, freeze rates on
   accrual, handle refunds and reversals, then implement signed-off manual
   monthly/partial payout reconciliation with evidence and duplicate prevention.
   No automatic transfers. Add statements, CRM and targets after access
   boundaries and financial regressions pass.

Automated DB fixture covers inactive draft defaults, RLS and role grants, invited
and deactivated agent rejection, duplicate attribution, and historical retention.
Run with `supabase test db` after rebuilding the disposable local database. The
fixture rolls back. Hosted staff, identity and payout journeys are out of scope
until those routes exist. Production is out of scope for this PR.
