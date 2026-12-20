# DairiQ / Ecodrops Group Technologies Limited — Paystack supplier split pilot (staging only)

## Scope and safety

This is **not a production release, settlement agreement or refund-recovery integration**.
The default-off database setting is `marketplace_paystack_split_settings.enabled`. The
pilot uses a **dedicated** `PAYSTACK_SPLIT_TEST_SECRET_KEY`, requires its `sk_test_` prefix,
and checks the staging Supabase URL before any provider request. The existing
Paystack secret and existing direct M-PESA, subscription, veterinary, delivery,
wallet/mixed payment and other flows are not replaced. Only orders voluntarily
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

Webhooks select the dedicated test key only for the pilot reference prefix, verify
the signature, then call the Paystack transaction verification endpoint. The
provider-returned status, test domain, reference, integer amount, KES, subaccount
identity, channel and integer fee must match. SQL finalization is atomic and
idempotent. A charge mismatch, unavailable verified subaccount fields, missing fee
or ambiguous initiation is a reconciliation hold, not a payment success.

## Controlled staging setup (after PR review, CI and staging designation)

1. Create a synthetic test-mode KES supplier subaccount in Paystack, using only
   Paystack-provided test bank details. Record the code and numeric provider
   account ID, and check the destination belongs to the intended synthetic
   supplier. Do not mark an unverified account verified locally to bypass the
   provider. Fetch Subaccount must return active, verified, KES, test,
   automatic settlement and the same code/id. If test mode cannot expose these,
   the pilot remains blocked until the provider confirms a test procedure.
2. In staging project `qggzkwovufvxcqyuxzla` only, configure
   `PAYSTACK_SPLIT_TEST_SECRET_KEY` securely under Edge Function secrets.
   Never paste a secret in PRs, logs, chats or SQL. Do not change the existing key.
3. Deploy the one migration before the four changed edge functions
   (`marketplace-paystack`, `paystack-webhook`, `marketplace-payment`, `marketplace-refund`)
   together with the shared module; deploy the frontend staging build. Confirm
   the database flag is false first. Set the Paystack test-mode webhook endpoint
   to the staging `paystack-webhook` URL after checking impact on any other
   test integration. Do not change the live webhook endpoint.
4. Provision the synthetic supplier mapping as a trusted staging operator.
   Replace placeholders with a real **synthetic staging supplier UUID**, the
   verified test subaccount code, and its numeric ID; never provision a real
   settlement account in this pilot:

   ```sql
   insert into public.marketplace_paystack_split_accounts
     (supplier_id, subaccount_code, provider_account_id, verified_at, enabled)
   values ('<synthetic-supplier-uuid>', '<ACCT_test_code>', '<test-account-id>', now(), true);
   -- Only after verifying the test secret, supplier mapping and synthetic users:
   update public.marketplace_paystack_split_settings set enabled=true where id;
   ```

5. Sign in to staging farmer and supplier accounts (test-only). Create an
   approved supplier with collection pickup/location and a synthetic product,
   use a KSh 2,000 basket, select collection, leave wallet unchecked, use Paystack,
   and select a test card or Paystack-hosted test M-PESA. No real phone/bank
   details or live key. Use the official Paystack test values.
6. Compare Paystack test Dashboard/Verify Transaction with
   `marketplace_paystack_split_ledger` (gross, supplier, commission, fee bearer,
   actual fee, net, status, reference), marketplace order, supplier display and
   the existing available balance. Test payment decline and repeated signed
   charge-success delivery, a missing settlement mapping, wallet/delivery exclusions,
   cancelled before/after charge confirmation, and full/partial approved refund
   requests. Confirm no write to legacy payout/wallet/collection ledgers.
7. Turn flag back off after the session. Do not remove existing reservations:
   their historical routing stays locked even when new reservations are disabled.
   Do not manually change confirmed split amounts, mark settlement true, issue
   refunds or replay historical notifications. Reconcile ambiguous attempts
   with Paystack test transaction records.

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

- Passed locally: five Node unit tests for eligibility, fixed split request,
  verified account, exact provider response/fee checks and staging-only test secret.
- Passed using the staging database inside a rolled-back transaction with synthetic
  records: default-off, missing mapping, KES arithmetic, failed charge, repeat
  reservation and confirmation, amount/domain mismatch, alternate rail block,
  late cancellation, supplier visibility, settlement batch exclusion, payout denial,
  full and partial refund approval held, wallet credit/legacy refund blocked.
  Both pilot tables were checked absent afterwards; there was no persistent
  migration, data, flag or money movement.
- CI and deployment are distinct from these simulations. Signed-in farmer/supplier,
  live **test-mode** hosted Paystack card/M-PESA, provider account verification,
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
