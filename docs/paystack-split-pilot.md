# DairiQ / Ecodrops Group Technologies Limited — Paystack supplier bank split

## Scope and safety

The bank split route supports production using **only the existing `PAYSTACK_SECRET_KEY`** (a live key). It verifies the live domain on the destination, ledger and transaction, and returns checkout to dairiq.com. Database mode must be explicitly set to `live` while disabled and before bank destinations exist. No new production secret or secret rotation is required. Leave the bank split feature disabled until live settlement/refund operations are approved; M-PESA transfers remain staging-only. The remainder of this runbook describes the synthetic staging pilot, not evidence of a live settlement agreement or refund-recovery integration.
Super Admin → Marketplace → Supplier Payouts now provides a global bank split switch and an explicit activation per verified supplier. Enabling globally opens bank setup; ordinary hosted payments continue for suppliers not opted in. Existing split attempts retain their frozen route even when disabled. Activate only after the supplier's bank destination is independently approved and ready. Each toggle requires a reason and is audited. The M-PESA transfer pilot remains separate.

The default-off database setting is `marketplace_paystack_split_settings.enabled`. The
production release reads only the existing `PAYSTACK_SECRET_KEY` from the Edge Function environment.
The test-only path requires a nonempty `sk_test_` key and checks the staging Supabase URL before
any provider request; a missing or live key fails closed in that path. The independently deployed staging branch retains its own existing sandbox configuration. The existing direct M-PESA,
subscription, veterinary, delivery, wallet/mixed payment and other flows are not replaced. Only orders voluntarily
using hosted Paystack, with one supplier, collection, KES and no wallet or driver
participate. A missing or unverified settlement mapping blocks pilot initialization.
An order with any existing payment attempt requires reconciliation/a fresh order.
Once reserved, the order cannot be switched to direct M-PESA, wallet or another
checkout. Retrying the same initialized checkout reuses its URL; an ambiguous
initialization is held, not reinitialized. A failed order needs a fresh order.

Paystack's Kenya single-subaccount split documentation describes a fixed per-payment
`transaction_charge` override and fee bearer. The proposed pilot sends the supplier
subaccount identifier, a fixed commission (minor units), `bearer: "account"` and
only hosted card/mobile_money. Paystack must authorize the individual channel and
subaccount. The existing order-creation RPC calculates the commission using supplier
overrides, applicable configuration, rounding/caps and the order amount: the pilot
takes that server-owned snapshot rather than accepting client-provided amounts.

### Example (KES)

| Item | Minor units | KSh |
|---|---:|---:|
| Checkout / verified charge | 200000 | 2,000.00 |
| Supplier allocation (before any provider settlement adjustments) | 190000 | 1,900.00 |
| DairiQ commission before fees | 10000 | 100.00 |
| Illustrative processing fee, borne by DairiQ | 3000 | 30.00 |
| DairiQ net allocation | 7000 | 70.00 |

Fee is unknown before provider verification. The actual verified transaction fee is
stored; the example fee is not an assumed Paystack tariff. Negative net allocation
is flagged for reconciliation if the provider fee exceeds DairiQ commission; the
supplier's amount is not silently reduced. Confirm exact fee deduction with Paystack.

The split ledger is the authoritative allocation/charge record; a split sale never
generates a legacy platform collection or supplier payable. The supplier portal
shows the allocations separately; neither supplier settlement batches nor payout
requests include the split orders. Withdrawal of ordinary balances is unchanged.
These are **allocation** figures, not a claim that a bank received money. The
settlement state stays UNVERIFIED until a future provider reconciliation
implementation can prove settlement by reference, net share, fee and destination.
Legacy platform reporting that only reads marketplace_ledger_entries will not
include split sales/commission; integrate the separate ledger before production.

Webhooks select the guarded staging test key only for the pilot reference prefix, verify
the signature, then call the Paystack transaction verification endpoint. The
provider-returned status, test domain, reference, integer amount, KES, subaccount
identity, channel and integer fee must match. SQL finalization is atomic and
idempotent. A charge mismatch, unavailable verified subaccount fields, missing fee
or ambiguous initiation is a reconciliation hold, not a payment success.

## 1a. Automated supplier settlement setup

Supplier → Payouts has a dedicated Paystack direct settlement form, visible only in
the enabled staging pilot. It pre-fills the confirmed supplier business name and
eligible existing bank name (where matched to the Paystack Kenyan bank directory)
and displays the masked number. Existing payout bank numbers are stored only as a
hash and mask, so the supplier must re-enter the complete **synthetic** number once.
A verified existing bank is matched server-side by bank, currency and account hash;
its evidence is linked to the review request rather than treating a wallet/mobile
number or a masked account as a bank destination.

The backend validates the Kenyan KES KE PSS bank list, accepts no supplier-entered
provider code, encrypts the synthetic number with AES-GCM using a key derived from
the selected staging test secret, and stores an immutable destination fingerprint and
versioned approval. Only Super Admin/System Admin can inspect the protected number
and approve/reject, with an independent reviewer ID, timestamp and reason retained.
The existing legacy payout account and ordinary payout review are unchanged.

Approval triggers backend subaccount creation using the Kenyan bank code and unique
destination marker. A persistent creation claim is recorded before calling Paystack;
a successful response saves the returned ACCT code and numeric provider ID but
is not sufficient for Ready. Fetch Subaccount must independently return the exact
bank, number (fingerprint), business name, code/ID, active verified test KES account
with automatic settlement. The API's default percentage is zero; each eligible split
checkout overrides it using the original immutable server-calculated fixed commission.

Provider create has no documented idempotency-key guarantee. A repeat action reuses
the saved mapping, or searches the provider's subaccounts for the unique creation
marker if the first outcome was ambiguous. No second POST is sent for the same
destination, even when reconciliation returns no match. The supplier can refresh
verification after approval without manually creating a subaccount or pasting a code.
Ambiguous, mismatched or inactive destinations remain Needs attention; reconcile with
Paystack support if needed. If the test integration uses a different field contract
or does not support verified test subaccounts, do not override the checks.

A bank change creates a new destination revision and immediately disables new split
checkout against the old mapping until independent reapproval and provider
verification. It does not update or deactivate the old Paystack subaccount, since
that might affect already initialized/prior payments. Returning to a previously
approved bank requires another approval and re-verifies the previous mapping rather
than creating another subaccount. A changed business name for the same bank that
does not match the provider's record is held for provider reconciliation rather than
creating a duplicate. Rotating the test secret requires re-confirming the same
synthetic bank number to refresh the encrypted record; the fingerprint and prior
mapping remain stable. The Payouts UI shows Not set up, Pending verification, Ready
or Needs attention. Ready means approved provider destination, **not** bank
settlement of a sale. No settlement is labelled Settled by Paystack in test mode.

## 1b. Separately flagged supplier M-PESA withdrawals via Paystack Transfers

**This is a different financial model from 1a.** Bank splits remain provider-managed
direct bank settlement. For an opted-in M-PESA supplier, eligible KES single-supplier
collection orders use an unsplit Paystack-hosted checkout and a frozen
`MPESA_TRANSFER` routing snapshot. Ecodrops receives the merchant collection
(net of processing fee) and owes the supplier share. This may constitute handling
supplier funds; Kenyan counsel and Paystack must approve the actual arrangement
before launch. No driver, delivery, wallet/mixed-pay pilot, direct DairiQ Till, live
transaction, historical backfill or change to Paystack merchant-level settlement
settings is authorized.

### Supplier setup and buyer collection

Supplier → Payouts → Paystack M-PESA withdrawals supports personal wallet,
business Till and Paybill. Supplier confirms the synthetic number, holder and
business account reference (required for Till/Paybill by the transfer API).
An independent Super/System Admin reviews synthetic ownership evidence. Details
are encrypted server-side; the UI displays a masked number. On approval the
backend claims recipient creation once, searches for an exact existing test
recipient, creates if absent, then fetches and matches account, recipient type,
currency, test domain, active flag, holder and code/id. A successful create alone
does **not** establish actual ownership, especially when provider account_name
is null. Unknown or ambiguous provider results require reconciliation; no repeated
POST. A changed destination needs reapproval; previous order route is immutable.
A supplier may return to bank split for new sales without converting old M-PESA
earnings. Only an approved destination may receive the old M-PESA earnings, and
bank split earnings are never eligible for a transfer.

The farmer uses hosted Paystack card/mobile money; direct Till and wallet funding
are blocked for the opted-in collection route. Record payment only after matching
the exact provider charge, test domain, KES, amount, unsplit identity and fee.
The same protected checkout ledger distinguishes the immutable route; separate
funding, collection confirmation, tariff, withdrawal and allocation tables protect
the M-PESA proceeds from both legacy settlement batches and separate bank splits.

A supplier must mark collection completed; the buyer then confirms actual receipt
from My Orders. The original supplier/global settlement hold days still apply.
A verified charge is **not** transferable balance. Paystack documents a Manual
Payouts option (merchant collections credited to Paystack Balance instead of
automatic merchant bank settlement) and /balance. Ecodrops must obtain written
confirmation that this can operate alongside automatic subaccount bank splits,
whether account-level Manual Payouts affects other DairiQ products, when exactly
each collection credits the balance, and what evidence links a transaction to
that credit. Do not change settlement settings, top up or draw unrelated funds
to make a synthetic order appear funded. The default-off staging gate requires
current written funding evidence; each charge separately needs a reviewer to
record its exact credited net (gross less processing fee) and unique balance
credit evidence. If checkout processing fee consumes more than commission, hold.
The /balance KES amount must cover gross withdrawal inclusive of fee; it is
not by itself evidence of supplier-specific funding.

### Fee and withdrawals

Only confirmed account-specific tariffs are accepted. The public pricing page is
reference material, not a live quote API. Paystack's published fee brackets and
help tables have inconsistencies at limits. Confirm the precise minimum,
maximum, minor-unit boundary, fee/tax and test-mode fee fields in writing. Obtain
a binding/current fee schedule or pre-submission quote guarantee. There is no
documented Kenya transfer prequote endpoint in the reviewed documentation.
The separate settings and tariff table start disabled/empty; do not invent a
confirmed tariff based on these public examples. A versioned, expiry-bound
approved fee schedule is required; immediately before submission the backend
rechecks current revision, fee, destination, eligibility and expiry. If exact
provider tariff cannot be guaranteed, do not enable real API submission.

For gross G and quoted fee F, solve G-F within the fee band's **net sent amount**
range; reject if no unique band satisfies the equation. Never subtract twice.
If a tier jump means a requested gross amount has no fixed point, ask the
supplier to adjust the amount. Example synthetic wallet G=100000 minor units,
F=2000, net=98000; withdraw KSh 1,000, recipient receives KSh 980, Paystack fee
KSh 20, one total ledger debit of KSh 1,000. For a synthetic Till/Paybill
first-band fee of KSh 40, the same gross would send KSh 960. No fees of this
kind are applied to automatic bank splits.

The quote expires after two minutes or when its tariff expires. The supplier
explicitly confirms gross, fee and net. Server-side reservation allocates gross
once against eligible order earnings; it serializes withdrawals and checks
provider balance plus outstanding reserved funds. Before POST /transfer the
same approved recipient is fetched again; the single durable withdrawal reference
is used, and retry is GET /transfer/verify/:reference only, never a second POST.
OTP approval is not bypassed or automated. A webhook is a signal; validate
signature and then verify transfer domain, reference, KES, source, net amount,
recipient identity, business reference and actual fee before Paid. Missing
or mismatched fee/reference/recipient stays in review. Provider-confirmed success
does not prove actual M-PESA receipt in test mode. Failure or reversal retains
the reservation until unique evidence of an actual balance credit is reviewed;
restore only the confirmed returned amount, not automatically gross or an
estimated fee. A provider-confirmed no-debit/no-transfer outcome can be reviewed
by an independent operator using the service-only reconciliation procedure;
a 404/time-out alone is insufficient. A new withdrawal requires a fresh quote
and new reference after the original is reconciled.

Refund/cancellation/dispute before withdrawal excludes the whole affected order
from available earnings pending review. After reservation or withdrawal, the
order's allocation identifies funds already committed; freeze further supplier
withdrawals for recovery review. Full and partial refunds remain review-only
in this staging pilot; neither wallet credit nor legacy provider refund is
executed. Actual recovery, customer refunds, retained fees, liability allocation,
chargebacks and debt resolution after real payout require an agreed provider
funding/recovery policy; this is deliberately not an automatic debt collection
or merchant-funded refund integration.

### Controlled staging checks (no live operation)

* Separate `marketplace_paystack_mpesa_settings.enabled` defaults to false.
  Deploy only after PR review, all migrations, and staging approval. The same
  staging-only `PAYSTACK_SECRET_KEY` test prefix guard is used; optional dedicated
  test override remains supported. New Edge function marketplace-paystack-mpesa
  verifies JWT. Existing webhook routes dedicated charge/withdrawal references.
* Do not enable the funding gate (`funding_confirmed_until` / `funding_evidence`)
  or transfer gate (`transfer_confirmed_until` / `transfer_evidence`) without
  documented Paystack agreement and explicit staging operator review. Tariffs
  are service-only rows by destination kind with revision UUID, provider evidence,
  approver, expiry and JSON bands [{min_minor,max_minor,fee_minor}]. No default
  bands are inserted. Synthetic fixtures expressly simulate those gates in CI only.
* Sign in as synthetic Kenyan supplier; set up wallet, Till, Paybill, reapproval,
  provider verification and retry; admin verifies ownership. Sign in as farmer;
  complete an eligible hosted test collection sale; confirm actual collection,
  observe withdrawal eligibility only after applicable hold and reviewed
  order-specific test credit. Do not bypass funding evidence if unavailable.
* Verify gross/fee/net on supplier screen; exercise fee gaps, changed version,
  insufficient supplier and provider balance, reserved gross, duplicate confirm,
  transfer verify/webhook success, failure, reversal, actual fee comparison and
  partial credit. Test full/partial refund review both before and after allocation.
* Actual M-PESA receipt, provider test-mode destination verification (wallet,
  Till, Paybill), fee and credit semantics, funding configuration/settlement
  coexistence, refund/chargeback recovery and counsel sign-off remain launch
  blockers until verified. Test mode cannot certify real settlement.
* Sources: https://paystack.com/docs/v2/ke/disbursements/transfers/recipients ,
  https://paystack.com/docs/api/transfer/ ,
  https://paystack.com/docs/v2/ke/disbursements/transfers/balance-management ,
  https://paystack.com/ke/pricing ,
  https://support.paystack.com/en/articles/2131074 ,
  https://support.paystack.com/en/articles/2132866 .

## Controlled staging setup (after PR review, CI and staging designation)

1. In staging project `qggzkwovufvxcqyuxzla` only, reuse the existing
   `PAYSTACK_SECRET_KEY` under Edge Function secrets if it is a test-mode key.
   No copying, disclosure or duplicate configuration is required for production.
   The independently deployed staging branch retains its existing sandbox configuration;
   do not replace or rotate that credential as part of the production release. Never paste a
   secret in PRs, logs, chats or SQL. Confirm the selected test credentials before
   enabling the feature; do not switch key sources after setup without re-confirming
   synthetic bank details (the key protects their encrypted records). Obtain
   Paystack-confirmed synthetic Kenyan bank test details; don't use real bank or phone numbers.
2. Deploy all three pilot migrations before the six edge functions
   (`marketplace-paystack`, `marketplace-paystack-setup`, `marketplace-paystack-mpesa`, `paystack-webhook`,
   `marketplace-payment`, `marketplace-refund`) with their shared modules;
   deploy the frontend staging build. Confirm the flag is false first.
   Set the Paystack test-mode webhook endpoint to the staging `paystack-webhook`
   URL after checking impact on other test integrations. Do not change the live webhook.
3. Only after verifying test credentials and synthetic accounts, enable the
   controlled staging feature flag:

   ```sql
   update public.marketplace_paystack_split_settings set enabled=true where id;
   ```

4. Sign in as an approved synthetic Kenyan supplier. Open Supplier → Payouts →
   Paystack direct settlement, confirm the business name and select the Kenyan bank
   from the directory, enter the synthetic bank number and confirm. Verify the
   Pending verification status. Re-submit the same details; confirm one request and
   one destination record. Sign in as the independent Super Admin/System Admin and
   open Platform → Marketplace → Supplier Payouts → Paystack supplier settlement
   reviews. Inspect the synthetic bank details, record the reason, approve and
   provision; confirm the returned code is saved server-side. Refresh verification;
   verify no duplicate subaccount is created. A successful create with is_verified
   false is **not** Ready. Test failure, bank change/reapproval and reuse; account
   changes must block new split checkout until independently verified.
5. Once the synthetic subaccount is Ready, sign in as a staging farmer. Create a
   KSh 2,000 synthetic collection order for that supplier, use no wallet, select
   Paystack, and use the official test card or supported Paystack-hosted test
   M-PESA. Verify the transaction, split allocation, supplier Payouts display and
   unchanged manual withdrawal balance. Test failed payment and repeated signed
   charge-success delivery, missing/paused setup, wallet/delivery exclusions,
   cancelled before/after charge confirmation, and full/partial approved refund
   requests. Confirm no write to legacy payout/wallet/collection ledgers.
6. Compare Paystack test Dashboard/Verify Transaction with the split ledger and
   preserve the test reference (not secrets/account numbers). Actual bank settlement
   and partner recovery remain UNVERIFIED even after a test charge succeeds.
7. Turn flag back off after the session. Retain existing reservations and versions.
   Do not manually change confirmed split amounts, mark settlement true, issue
   refunds or replay historical notifications. Resolve ambiguous attempts through
   Paystack test reconciliation without retrying creation.


## Refunds and reversals

Cancellation still creates an original-payment refund **review** case, including
late success after cancellation. Full and partial decisions are available; pilot
cases cannot opt into DairiQ wallet credit. Existing refund initiation, manual
confirmation, legacy refund ledger and supplier recovery/withdrawal paths are
blocked for split orders. Approval does not mean returned funds. Test-mode
payment verification is not evidence of settled partner shares or partner recovery.
No merchant-funded Transfers, Till collection, cash advance, fake supplier payable
or automatic refund from Ecodrops' Paystack balance is used.

The proposed economic model is supplier returns its attributable share and DairiQ
returns its appropriate commission under the agreed refund commission policy;
fees, chargebacks, post-settlement recovery, rounding, timing, liability and any
residual shortfall require written Paystack confirmation. E.g. if a proportional
KSh 500 refund of the example were authorized, the tentative allocation is
KSh 475 supplier / KSh 25 DairiQ before fee adjustments; that is a scenario, not
proof Paystack supports or actually implements this allocation. The existing
commission policy can differ (full reversal, no reversal, pro rata). Do not force
this illustrative allocation into provider or financial ledgers. Full and partial
refunds are held until funding and recovery are confirmed.

## Draft questions to Paystack — do not send

**Subject: Kenya marketplace split settlements and managed delivery allocation**

Hello Paystack Kenya team,

Ecodrops Group Technologies Limited operates DairiQ, a Kenyan marketplace connecting
farmers with independent suppliers and drivers. We want Paystack to settle each
partner directly, leaving Ecodrops only its contractual commission net of its fees,
rather than receiving and redistributing partner funds.

Please confirm in writing:

1. Under our Kenya integration, may we use a verified supplier subaccount and a
   fixed `transaction_charge` on KES hosted M-PESA and card payments? Which
   settlement destinations, verification/KYC, bank requirements and account types
   are supported? Are subaccount settlement shares paid separately by Paystack
   without entering Ecodrops' merchant balance/Till? Can we test both channels
   with a verified synthetic KES subaccount and obtain split/fee details from the API?
2. With `bearer: account`, does Paystack deduct the processing fee solely from
   Ecodrops' commission, and what happens if the fee exceeds that commission?
   Does a KSh 2,000 charge with KSh 100 fixed commission give the supplier
   KSh 1,900 before any separately agreed fee? What taxes, fees, minimums and
   reserves apply, and which party bears each? Which settlement API/report,
   identifiers, event types and timestamps prove each amount and destination?
3. Delivery is assigned after payment. Can Paystack hold the delivery component
   separately under a provider-managed conditional settlement arrangement, allow
   a driver to be assigned/replaced after checkout, and release only to the
   final driver after independently verifiable proof of delivery? What APIs,
   activities and settlement time limits govern release/cancellation/reassignment?
   Can a driver's personal Kenyan M-PESA account or bank account receive the
   share directly? What KYC, consent, partner terms and operational restrictions apply?
4. Before settlement, who funds full/partial refunds, cancelled collection, failed
   delivery, cancellation of the driver component, and chargebacks? Can Paystack
   reverse or reduce each allocation independently? After supplier/driver settlement,
   does Paystack recover or debit the partner's share directly, hold reserves,
   net future settlements, or debit Ecodrops alone? Who bears each shortfall,
   chargeback fee, processing fee and any unrecovered partner balance? What
   evidence is available for every reversal and partner recovery? Can a partial
   refund preserve unrelated delivery or supplier allocations, and can the original
   commission policy be represented? How do retries and duplicate notifications work?
5. Is the above a provider-managed marketplace settlement product rather than
   merchant-funded Paystack Transfers? Please identify the contract/product,
   required approvals, regulated payment responsibilities, compliance/KYC and
   any limits applicable to Ecodrops, the suppliers and drivers in Kenya, and
   whether escrow/conditional release is supported rather than a normal settlement
   timing delay. What can sandbox prove and what requires a controlled live
   certification? Please provide sample response payloads and reconciliation reports.
6. If no conditional delivery solution is supported, please confirm the limitation
   explicitly so we can keep delivery outside this pilot and avoid merchant-funded
   redistribution.

Regards,
DairiQ / Ecodrops Group Technologies Limited

## Test evidence and launch gate

- Passed locally: eleven Node contract and mock-lifecycle tests covering supplier setup, protected bank number, readiness, duplicate-create recovery, eligibility, fixed split request,
  verified account, exact provider response/fee checks and staging-only test secret.
- Passed using the staging database inside a rolled-back transaction with synthetic
  records: default-off, missing mapping, KES arithmetic, failed charge, repeat
  reservation and confirmation, amount/domain mismatch, alternate rail block,
  late cancellation, supplier visibility, settlement batch exclusion, payout denial,
  full and partial refund approval held, wallet credit/legacy refund blocked.
  A second rolled-back synthetic setup lifecycle verified ownership, default-off, existing bank match, independent review, duplicate creation claims, verification failure, bank change disabling the old mapping, stale response protection, reapproval and prior mapping reuse. Pilot tables were checked absent afterwards; there was no persistent
  migration, data, flag or money movement.
- CI and deployment are distinct from these simulations. Signed-in farmer/supplier setup and approval, actual provider subaccount creation/verification,
  **test-mode** hosted Paystack card/M-PESA,
  actual signed webhook replay, provider refund recovery, chargeback funding,
  individual settlement evidence, exact fee treatment, driver delayed assignment
  and conditional settlement are not established by synthetic assertions.
- Production is blocked pending written provider and internal legal/commercial
  confirmation, test end-to-end credentials/session, verified settlement/recovery
  evidence or controlled certification, reporting/operations readiness, and explicit
  production approval. Driver settlement remains entirely out of scope.

Official references:
- https://paystack.com/docs/v2/ke/payments/split-payments/single-split
- https://paystack.com/docs/v2/ke/payments/split-payments/subaccounts
- https://paystack.com/docs/api/subaccount/
- https://paystack.com/docs/api/transaction/
- https://paystack.com/docs/payments/verify-payments/
- https://paystack.com/docs/payments/refunds/
- https://paystack.com/docs/v2/ke/developer-tools/integration/test-payments
