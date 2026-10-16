/*
# Add site_settings table for editable contact details

1. New Tables
- `site_settings` — stores platform-wide editable settings (contact email, phone, office address, help centre URL, etc.)
  - `id` (int, primary key, always 1 — singleton row)
  - `contact_email` (text, default 'hello@dairiq.app')
  - `contact_phone` (text, default '+254 700 000 000')
  - `office_address` (text, multiline, default Nairobi office)
  - `help_centre_url` (text, default '/help')
  - `updated_at` (timestamptz, auto-updated)
  - `updated_by` (uuid, references auth.users, nullable)

2. Security
- RLS enabled on `site_settings`.
- SELECT: public (anon + authenticated) — the contact page needs to display these without login.
- INSERT/UPDATE/DELETE: authenticated only — restricted to platform admins (FARM_OWNER or FARM_ADMIN role in farm_memberships).
- A trigger auto-updates `updated_at` on every change.

3. Bootstrap
- Inserts a singleton row with id=1 and default values so the contact page works immediately.
*/

CREATE TABLE IF NOT EXISTS site_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  contact_email text NOT NULL DEFAULT 'hello@dairiq.app',
  contact_phone text NOT NULL DEFAULT '+254 700 000 000',
  office_address text NOT NULL DEFAULT 'Nairobi, Kenya
Ngong Lane Plaza
Ngong Road',
  help_centre_url text NOT NULL DEFAULT '/help',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

ALTER TABLE site_settings ENABLE ROW LEVEL SECURITY;

-- Public read: contact page is visible to everyone
DROP POLICY IF EXISTS "public_read_site_settings" ON site_settings;
CREATE POLICY "public_read_site_settings"
ON site_settings FOR SELECT
TO anon, authenticated
USING (true);

-- Only authenticated platform admins can modify
DROP POLICY IF EXISTS "admin_insert_site_settings" ON site_settings;
CREATE POLICY "admin_insert_site_settings"
ON site_settings FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM farm_memberships fm
    WHERE fm.user_id = auth.uid()
    AND fm.role IN ('FARM_OWNER', 'FARM_ADMIN')
    AND fm.status = 'ACTIVE'
  )
);

DROP POLICY IF EXISTS "admin_update_site_settings" ON site_settings;
CREATE POLICY "admin_update_site_settings"
ON site_settings FOR UPDATE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM farm_memberships fm
    WHERE fm.user_id = auth.uid()
    AND fm.role IN ('FARM_OWNER', 'FARM_ADMIN')
    AND fm.status = 'ACTIVE'
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM farm_memberships fm
    WHERE fm.user_id = auth.uid()
    AND fm.role IN ('FARM_OWNER', 'FARM_ADMIN')
    AND fm.status = 'ACTIVE'
  )
);

DROP POLICY IF EXISTS "admin_delete_site_settings" ON site_settings;
CREATE POLICY "admin_delete_site_settings"
ON site_settings FOR DELETE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM farm_memberships fm
    WHERE fm.user_id = auth.uid()
    AND fm.role IN ('FARM_OWNER', 'FARM_ADMIN')
    AND fm.status = 'ACTIVE'
  )
);

-- Auto-update updated_at trigger
CREATE OR REPLACE FUNCTION update_site_settings_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  NEW.updated_by = auth.uid();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS site_settings_updated_at ON site_settings;
CREATE TRIGGER site_settings_updated_at
BEFORE UPDATE ON site_settings
FOR EACH ROW EXECUTE FUNCTION update_site_settings_timestamp();

-- Bootstrap singleton row
INSERT INTO site_settings (id) VALUES (1)
ON CONFLICT (id) DO NOTHING;
