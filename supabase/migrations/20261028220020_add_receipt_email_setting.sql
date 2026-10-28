-- Add toggle for automated payment receipt emails
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS receipt_emails_enabled boolean NOT NULL DEFAULT true;
