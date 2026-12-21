# Celcom SMS cutover

The shared SMS sender covers marketplace SMS, subscription SMS, admin test SMS,
and internal payment and authentication SMS. Email dispatch is unchanged.
By default the configured provider is still Twilio. Celcom never falls back to
Twilio after a failure or uncertain submission.

## Staging smoke test

1. Deploy the changed Edge Functions with the same gateway settings: `send-sms`,
   `auth-2fa`, `admin-test-message`, `marketplace-notifications`, and
   `subscription-notifications`. Keep production unchanged.
2. In staging Edge Function Secrets, set `CELCOM_API_KEY`, `CELCOM_PARTNER_ID`,
   and `CELCOM_SENDER_ID` using the sender enabled on the Celcom test account.
   Never commit or log the secret. The public Celcom endpoint can send to real
   phones even using test credits; get approval for the intended test number(s).
3. Set `CELCOM_STAGING_ALLOWED_NUMBERS` to the approved Kenyan numbers only
   (comma-separated). Stage the switch using `SMS_PROVIDER=celcom`. Without an
   allowlisted number the staging function cannot send via Celcom.
4. Send one fresh SMS via the signed-in admin test tool and record the provider
   reference. Ask the recipient to verify receipt and check the message ID in
   Celcom's delivery report/dashboard. A provider reference means *accepted*,
   not delivered. Then test a disposable login account through the OTP flow.
5. For queue tests, set `CELCOM_SMS_NOT_BEFORE` to a fresh UTC ISO timestamp
   before creating new synthetic order, driver assignment and subscription
   events. Older and previously attempted SMS do not get sent through Celcom.
   An ambiguous response is not immediately retried or sent to the old gateway.

## Production gate

Require separate release approval, carrier sender approval, dedicated live
credentials and a signed-in staging pass (including OTP). Choose a new cutover
timestamp and verify sender, acceptance and handset receipt on Safaricom and
Airtel if both are in scope. Do not replay old failures. Restore the prior
provider setting if necessary, without assuming the expired account can send.

Run local contract tests with `node --test tests/sms/provider.test.mjs` on Node
22.18+ (or 24+). They use a fake request function and never send a text.
