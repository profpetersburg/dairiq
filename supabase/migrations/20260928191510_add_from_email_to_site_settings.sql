/*
# Add from_email column to site_settings

1. Modified Tables
- `site_settings` — adds `from_email` (text, default 'noreply@dairiq.app') so the admin can configure the sender address used by the invitation email edge function. This matters because Resend requires the from-domain to be verified.
*/

ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS from_email text NOT NULL DEFAULT 'noreply@dairiq.app';
