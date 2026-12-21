BEGIN;
SET LOCAL search_path = public, extensions;
SELECT plan(1);
SELECT lives_ok($assertions$
DO $test$
DECLARE
  test_user uuid := gen_random_uuid();
  staff uuid;
  customer uuid := gen_random_uuid();
  table_name text;
BEGIN
  IF EXISTS (
    SELECT 1 FROM unnest(ARRAY['anon','authenticated']) AS roles(role_name)
    WHERE has_schema_privilege(role_name, 'staff_acquisition', 'USAGE')
  ) THEN RAISE EXCEPTION 'A web role can access the staff schema'; END IF;

  FOREACH table_name IN ARRAY ARRAY['staff_directory','referral_codes','attributions','rule_versions']
  LOOP
    IF NOT EXISTS (
      SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='staff_acquisition' AND c.relname=table_name AND c.relrowsecurity
    ) THEN RAISE EXCEPTION 'RLS is off for %', table_name; END IF;
  END LOOP;

  IF has_table_privilege('service_role','staff_acquisition.attributions','UPDATE')
     OR has_table_privilege('service_role','staff_acquisition.attributions','DELETE')
     OR has_table_privilege('service_role','staff_acquisition.rule_versions','UPDATE')
  THEN RAISE EXCEPTION 'History or rule version can be changed directly'; END IF;

  IF (SELECT count(*) FROM staff_acquisition.rule_versions) <> 4
    OR NOT EXISTS (SELECT FROM staff_acquisition.rule_versions WHERE acquisition_type='farmer' AND threshold=1 AND rate_bps=1500)
    OR NOT EXISTS (SELECT FROM staff_acquisition.rule_versions WHERE acquisition_type='driver' AND threshold=5 AND fixed_minor=50000)
    OR NOT EXISTS (SELECT FROM staff_acquisition.rule_versions WHERE acquisition_type='vet' AND threshold=3 AND fixed_minor=100000)
    OR NOT EXISTS (SELECT FROM staff_acquisition.rule_versions WHERE acquisition_type='supplier' AND threshold=5 AND fixed_minor=150000)
    OR EXISTS (SELECT FROM staff_acquisition.rule_versions WHERE approval_state<>'draft' OR activation_share_bps<>10000)
  THEN RAISE EXCEPTION 'Issue #216 draft rules do not match'; END IF;

  INSERT INTO auth.users(id,email) VALUES(test_user,test_user||'@example.invalid');
  INSERT INTO staff_acquisition.staff_directory(auth_user_id,staff_code,display_name,workspace_role,employment_type)
  VALUES(test_user,'DQ-QA-ISSUE216','Synthetic staff 216','sales_agent','commission_only') RETURNING id INTO staff;
  INSERT INTO staff_acquisition.referral_codes(code,staff_id) VALUES('TEST216A',staff);
  BEGIN
    INSERT INTO staff_acquisition.attributions(acquisition_type,subject_id,staff_id,referral_code)
    VALUES('farmer',customer,staff,'TEST216A');
    RAISE EXCEPTION 'Invited agent incorrectly accepted a referral';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE staff_acquisition.staff_directory SET status='active' WHERE id=staff;
  INSERT INTO staff_acquisition.attributions(acquisition_type,subject_id,staff_id,referral_code)
  VALUES('farmer',customer,staff,'TEST216A');
  BEGIN
    INSERT INTO staff_acquisition.attributions(acquisition_type,subject_id,staff_id,referral_code)
    VALUES('farmer',customer,staff,'TEST216A');
    RAISE EXCEPTION 'Duplicate attribution accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  UPDATE staff_acquisition.staff_directory SET status='deactivated',deactivated_at=now() WHERE id=staff;
  BEGIN
    INSERT INTO staff_acquisition.attributions(acquisition_type,subject_id,staff_id,referral_code)
    VALUES('driver',gen_random_uuid(),staff,'TEST216A');
    RAISE EXCEPTION 'Deactivated agent incorrectly accepted a referral';
  EXCEPTION WHEN check_violation THEN NULL; END;
  IF NOT EXISTS (SELECT FROM staff_acquisition.attributions WHERE subject_id=customer AND staff_id=staff)
  THEN RAISE EXCEPTION 'Historical attribution was lost'; END IF;
END;
$test$;
$assertions$, 'staff foundation: draft rules, privilege isolation, unique attribution, and revocation');
SELECT * FROM finish();
ROLLBACK;
