/*
  WhatsApp support contact configuration.
  Public clients can read these fields; existing site_settings RLS policies
  restrict writes to Super Admins.
*/
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS whatsapp_phone text NOT NULL DEFAULT '254701406894',
  ADD COLUMN IF NOT EXISTS whatsapp_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS whatsapp_message text NOT NULL DEFAULT 'Hello DairiQ, I need assistance.';

COMMENT ON COLUMN public.site_settings.whatsapp_phone IS 'WhatsApp destination in international digits-only format (country code + number).';
COMMENT ON COLUMN public.site_settings.whatsapp_enabled IS 'Whether the WhatsApp support channel is shown to users.';
COMMENT ON COLUMN public.site_settings.whatsapp_message IS 'Prefilled greeting used by the WhatsApp click-to-chat link.';
