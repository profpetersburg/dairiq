-- Issue #216, first staging slice. This schema has no accrual or payout writers.
CREATE SCHEMA staff_acquisition;
REVOKE ALL ON SCHEMA staff_acquisition FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA staff_acquisition TO service_role;

CREATE TABLE staff_acquisition.staff_directory (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  staff_code text NOT NULL UNIQUE CHECK (staff_code ~ '^DQ-[A-Z0-9-]{3,30}$'),
  display_name text NOT NULL CHECK (length(btrim(display_name)) BETWEEN 1 AND 150),
  workspace_role text NOT NULL CHECK (workspace_role IN ('sales_agent','sales_manager','regional_manager','finance','operations','support','super_admin')),
  employment_type text NOT NULL CHECK (employment_type IN ('permanent','contract','commission_only')),
  manager_id uuid REFERENCES staff_acquisition.staff_directory(id) ON DELETE RESTRICT CHECK (manager_id <> id),
  territory text,
  status text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited','active','deactivated')),
  created_at timestamptz NOT NULL DEFAULT now(),
  deactivated_at timestamptz,
  CHECK (status <> 'active' OR auth_user_id IS NOT NULL),
  CHECK ((status = 'deactivated') = (deactivated_at IS NOT NULL))
);

CREATE TABLE staff_acquisition.referral_codes (
  code text PRIMARY KEY CHECK (code ~ '^[A-Z0-9]{8,32}$'),
  staff_id uuid NOT NULL UNIQUE REFERENCES staff_acquisition.staff_directory(id) ON DELETE RESTRICT,
  issued_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  UNIQUE (staff_id, code),
  CHECK (revoked_at IS NULL OR revoked_at >= issued_at)
);

CREATE TABLE staff_acquisition.attributions (
  acquisition_type text NOT NULL CHECK (acquisition_type IN ('farmer','driver','vet','supplier')),
  subject_id uuid NOT NULL,
  staff_id uuid NOT NULL,
  referral_code text NOT NULL,
  attributed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (acquisition_type, subject_id),
  FOREIGN KEY (staff_id, referral_code) REFERENCES staff_acquisition.referral_codes(staff_id, code) ON DELETE RESTRICT
);

CREATE INDEX staff_acquisition_attributions_staff_time
  ON staff_acquisition.attributions (staff_id, attributed_at DESC);

CREATE FUNCTION staff_acquisition.guard_referral_attribution() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM staff_acquisition.referral_codes AS r
    JOIN staff_acquisition.staff_directory AS s ON s.id = r.staff_id
    WHERE r.staff_id = NEW.staff_id AND r.code = NEW.referral_code
      AND r.revoked_at IS NULL AND s.status = 'active'
    FOR SHARE OF r, s
  ) THEN
    RAISE EXCEPTION 'Active staff referral required' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION staff_acquisition.guard_referral_attribution() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION staff_acquisition.guard_referral_attribution() TO service_role;
CREATE TRIGGER guard_referral_attribution BEFORE INSERT ON staff_acquisition.attributions
  FOR EACH ROW EXECUTE FUNCTION staff_acquisition.guard_referral_attribution();

CREATE TABLE staff_acquisition.rule_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  acquisition_type text NOT NULL CHECK (acquisition_type IN ('farmer','driver','vet','supplier')),
  version integer NOT NULL CHECK (version > 0),
  qualifying_event text NOT NULL,
  threshold integer NOT NULL CHECK (threshold > 0),
  currency text NOT NULL DEFAULT 'KES' CHECK (currency = 'KES'),
  rate_bps integer CHECK (rate_bps BETWEEN 1 AND 10000),
  fixed_minor bigint CHECK (fixed_minor > 0),
  activation_share_bps integer NOT NULL DEFAULT 10000 CHECK (activation_share_bps BETWEEN 0 AND 10000),
  approval_state text NOT NULL DEFAULT 'draft' CHECK (approval_state = 'draft'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (acquisition_type, version),
  CHECK (num_nonnulls(rate_bps, fixed_minor) = 1),
  CHECK ((acquisition_type, qualifying_event) IN (
    ('farmer', 'first_verified_subscription'),
    ('driver', 'completed_delivery'),
    ('vet', 'paid_completed_consultation'),
    ('supplier', 'paid_completed_order')
  ))
);

INSERT INTO staff_acquisition.rule_versions
  (acquisition_type, version, qualifying_event, threshold, rate_bps, fixed_minor)
VALUES
  ('farmer',   1, 'first_verified_subscription', 1, 1500, NULL),
  ('driver',   1, 'completed_delivery',          5, NULL,  50000),
  ('vet',      1, 'paid_completed_consultation',  3, NULL, 100000),
  ('supplier', 1, 'paid_completed_order',         5, NULL, 150000);

ALTER TABLE staff_acquisition.staff_directory ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_acquisition.referral_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_acquisition.attributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_acquisition.rule_versions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA staff_acquisition FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON staff_acquisition.staff_directory, staff_acquisition.referral_codes TO service_role;
GRANT SELECT, INSERT ON staff_acquisition.attributions TO service_role;
GRANT SELECT ON staff_acquisition.rule_versions TO service_role;
