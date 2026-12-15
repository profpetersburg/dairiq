/*
  Allow Super Admins to independently enable the in-app support channel.
  Defaults to enabled to preserve the existing support experience.
*/
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS support_in_app_enabled boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN public.site_settings.support_in_app_enabled IS
  'Whether the in-app DairiQ support chat and ticket channel is available to users.';
