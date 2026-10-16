/*
# Add Promo Banner Schedule Dates

## Overview
Adds start and end date columns to site_settings so admins can schedule
how long the promo banner runs. The banner only shows between these dates.

## Changes
### site_settings table
- `promo_start_at` (timestamptz, nullable) — when the banner becomes visible
- `promo_end_at` (timestamptz, nullable) — when the banner stops showing
- If both are NULL, the banner shows whenever promo_enabled is true (no schedule)
- If only start is set, shows indefinitely after that date
- If only end is set, shows until that date
- If both are set, shows only between those dates
*/

ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS promo_start_at timestamptz,
  ADD COLUMN IF NOT EXISTS promo_end_at timestamptz;
