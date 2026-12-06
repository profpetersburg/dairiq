/*
# Update consultation saving to start withdrawal periods on administration

Keeps the existing RPC contract and idempotency behaviour. Prescriptions retain
milk/meat withdrawal durations, but do not start a withdrawal period until a
real dose is recorded via record_treatment_administration().
*/
CREATE OR REPLACE FUNCTION save_vet_consultation(
  p_consultation_id uuid,
  p_findings text DEFAULT NULL,
  p_completed_at timestamptz DEFAULT NULL,
  p_diagnoses jsonb DEFAULT NULL,
  p_treatments jsonb DEFAULT NULL,
  p_vaccinations jsonb DEFAULT NULL,
  p_procedures jsonb DEFAULT NULL,
  p_lab_tests jsonb DEFAULT NULL,
  p_followups jsonb DEFAULT NULL,
  p_client_request_id text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_consultation vet_consultations;
  v_vet_name text;
  v_event_id uuid;
  v_withdrawal_id uuid;
  v_diag jsonb;
  v_treat jsonb;
  v_vacc jsonb;
  v_proc jsonb;
  v_lab jsonb;
  v_follow jsonb;
  v_diag_id uuid;
  v_treat_id uuid;
  v_animal_id uuid;
  v_milk_days integer;
  v_meat_days integer;
  v_event_type text;
  v_severity text;
  v_withdrawal_end date;
  v_result jsonb;
  v_animal_status text := NULL;
  v_health_event_ids uuid[] := ARRAY[]::uuid[];
  v_withdrawal_ids uuid[] := ARRAY[]::uuid[];
  v_status_updates jsonb := '{}'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'You must be signed in to record a consultation' USING ERRCODE = '28000';
  END IF;

  -- Idempotency lookup occurs only after authentication, avoiding disclosure
  -- of another user's cached consultation response to unauthenticated callers.
  IF p_client_request_id IS NOT NULL AND btrim(p_client_request_id) <> '' THEN
    SELECT i.response INTO v_result
    FROM sync_idempotency i
    JOIN vet_consultations vc ON vc.id::text = i.entity_id
    WHERE i.idempotency_key = 'vet_consultation_save:' || btrim(p_client_request_id)
      AND i.status = 'SUCCESS'
      AND (
        vc.veterinarian_user_id = auth.uid()
        OR is_platform_super_admin()
      )
      AND (
        vet_has_farm_access(vc.farm_id)
        OR is_platform_super_admin()
      )
    LIMIT 1;
    IF FOUND THEN
      RETURN v_result;
    END IF;
  END IF;

  IF (p_diagnoses IS NOT NULL AND jsonb_typeof(p_diagnoses) <> 'array')
     OR (p_treatments IS NOT NULL AND jsonb_typeof(p_treatments) <> 'array')
     OR (p_vaccinations IS NOT NULL AND jsonb_typeof(p_vaccinations) <> 'array')
     OR (p_procedures IS NOT NULL AND jsonb_typeof(p_procedures) <> 'array')
     OR (p_lab_tests IS NOT NULL AND jsonb_typeof(p_lab_tests) <> 'array')
     OR (p_followups IS NOT NULL AND jsonb_typeof(p_followups) <> 'array') THEN
    RAISE EXCEPTION 'Clinical record inputs must be JSON arrays'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_consultation FROM vet_consultations WHERE id = p_consultation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Consultation not found' USING ERRCODE = 'P0002';
  END IF;

  -- Authority: the caller must be the consulting vet AND have farm access.
  IF v_consultation.veterinarian_user_id <> auth.uid()
     AND NOT is_platform_super_admin() THEN
    RAISE EXCEPTION 'Only the consulting veterinarian can complete this consultation'
      USING ERRCODE = '42501';
  END IF;
  IF NOT is_platform_super_admin()
     AND NOT vet_has_farm_access(v_consultation.farm_id) THEN
    RAISE EXCEPTION 'You do not have access to this farm' USING ERRCODE = '42501';
  END IF;

  IF p_completed_at IS NOT NULL
     AND p_completed_at > now() + interval '5 minutes' THEN
    RAISE EXCEPTION 'Consultation completion time cannot be in the future'
      USING ERRCODE = '22023';
  END IF;

  IF v_consultation.status NOT IN ('SCHEDULED', 'IN_PROGRESS') THEN
    RAISE EXCEPTION 'A consultation in status % cannot be completed', v_consultation.status
      USING ERRCODE = '22023';
  END IF;

  SELECT coalesce(full_name, 'Farm veterinarian') INTO v_vet_name
  FROM veterinarian_profiles WHERE user_id = v_consultation.veterinarian_user_id;

  -- Each clinical array is validated against the consultation farm immediately
  -- before its records are inserted. No cross-array placeholder loop is needed.

  -- Diagnoses -----------------------------------------------------------------
  IF p_diagnoses IS NOT NULL THEN
    FOR v_diag IN SELECT * FROM jsonb_array_elements(p_diagnoses) LOOP
      v_animal_id := (v_diag ->> 'animal_id')::text::uuid;
      IF NOT EXISTS (SELECT 1 FROM animals a WHERE a.id = v_animal_id AND a.farm_id = v_consultation.farm_id) THEN
        RAISE EXCEPTION 'Animal % does not belong to this farm', v_animal_id USING ERRCODE = '23514';
      END IF;
      v_severity := coalesce(v_diag ->> 'severity', '"MODERATE"')::text;
      v_severity := btrim(v_severity, '"');
      INSERT INTO animal_diagnoses (farm_id, animal_id, consultation_id, diagnosis, severity, icd_code, notes, diagnosed_by)
      VALUES (
        v_consultation.farm_id, v_animal_id, v_consultation.id,
        btrim((v_diag ->> 'diagnosis')::text, '"'),
        v_severity,
        nullif(btrim(coalesce((v_diag ->> 'icd_code')::text, ''), '"'), ''),
        nullif(btrim(coalesce((v_diag ->> 'notes')::text, ''), '"'), ''),
        auth.uid()
      )
      RETURNING id INTO v_diag_id;
      v_health_event_ids := v_health_event_ids || v_diag_id;

      -- Mirror into the farm's health_events (single source of truth for the farmer).
      INSERT INTO health_events (farm_id, animal_id, date, event_type, description, vet, status)
      VALUES (
        v_consultation.farm_id, v_animal_id,
        COALESCE(p_completed_at::date, CURRENT_DATE),
        CASE v_severity
          WHEN 'CRITICAL' THEN 'Treatment'
          ELSE 'Routine Check'
        END,
        'Diagnosis: ' || btrim((v_diag ->> 'diagnosis')::text, '"')
          || CASE WHEN coalesce((v_diag ->> 'notes')::text, '') NOT IN ('', 'null')
                  THEN ' — ' || btrim(coalesce((v_diag ->> 'notes')::text, ''), '"') ELSE '' END,
        v_vet_name,
        CASE v_severity WHEN 'CRITICAL' THEN 'Active' ELSE 'Complete' END
      )
      RETURNING id INTO v_event_id;
      v_health_event_ids := v_health_event_ids || v_event_id;

      IF v_severity IN ('SEVERE', 'CRITICAL') THEN
        UPDATE animals SET status = 'Sick' WHERE id = v_animal_id;
      END IF;
    END LOOP;
  END IF;

  -- Treatments ----------------------------------------------------------------
  IF p_treatments IS NOT NULL THEN
    FOR v_treat IN SELECT * FROM jsonb_array_elements(p_treatments) LOOP
      v_animal_id := (v_treat ->> 'animal_id')::text::uuid;
      IF NOT EXISTS (SELECT 1 FROM animals a WHERE a.id = v_animal_id AND a.farm_id = v_consultation.farm_id) THEN
        RAISE EXCEPTION 'Animal % does not belong to this farm', v_animal_id USING ERRCODE = '23514';
      END IF;
      v_milk_days := NULLIF(btrim(coalesce((v_treat ->> 'withdrawal_days_milk')::text, ''), '"'), '')::integer;
      v_meat_days := NULLIF(btrim(coalesce((v_treat ->> 'withdrawal_days_meat')::text, ''), '"'), '')::integer;

      INSERT INTO animal_treatments (farm_id, animal_id, consultation_id, drug_name, dosage, route, frequency, duration_days, instructions, status, prescribed_by, withdrawal_days_milk, withdrawal_days_meat, product_manufacturer, product_batch_number)
      VALUES (
        v_consultation.farm_id, v_animal_id, v_consultation.id,
        btrim((v_treat ->> 'drug_name')::text, '"'),
        nullif(btrim(coalesce((v_treat ->> 'dosage')::text, ''), '"'), ''),
        CASE WHEN coalesce((v_treat ->> 'route')::text, '') NOT IN ('', 'null')
             THEN btrim(coalesce((v_treat ->> 'route')::text, 'OTHER'), '"')
             ELSE 'OTHER' END,
        nullif(btrim(coalesce((v_treat ->> 'frequency')::text, ''), '"'), ''),
        NULLIF(btrim(coalesce((v_treat ->> 'duration_days')::text, ''), '"'), '')::integer,
        nullif(btrim(coalesce((v_treat ->> 'instructions')::text, ''), '"'), ''),
        'PRESCRIBED',
        auth.uid(),
        v_milk_days,
        v_meat_days,
        nullif(btrim(coalesce((v_treat ->> 'product_manufacturer')::text, ''), '"'), ''),
        nullif(btrim(coalesce((v_treat ->> 'product_batch_number')::text, ''), '"'), '')
      )
      RETURNING id INTO v_treat_id;

      v_event_type := 'Treatment';
      -- A prescription alone does not start a withdrawal clock. The actual
      -- administration RPC creates the milk/meat withdrawal periods.

      INSERT INTO health_events (farm_id, animal_id, date, event_type, description, vet, status, withdrawal_end)
      VALUES (
        v_consultation.farm_id, v_animal_id,
        COALESCE(p_completed_at::date, CURRENT_DATE),
        v_event_type,
        'Treatment: ' || btrim((v_treat ->> 'drug_name')::text, '"')
          || CASE WHEN coalesce((v_treat ->> 'dosage')::text, '') NOT IN ('', 'null')
                  THEN ' ' || btrim(coalesce((v_treat ->> 'dosage')::text, ''), '"') ELSE '' END
          || CASE WHEN coalesce((v_treat ->> 'instructions')::text, '') NOT IN ('', 'null')
                  THEN ' — ' || btrim(coalesce((v_treat ->> 'instructions')::text, ''), '"') ELSE '' END,
        v_vet_name,
        'Active',
        NULL
      )
      RETURNING id INTO v_event_id;
      v_health_event_ids := v_health_event_ids || v_event_id;

      -- Withdrawal windows are created only when a dose is recorded.
    END LOOP;
  END IF;

  -- Vaccinations ---------------------------------------------------------------
  IF p_vaccinations IS NOT NULL THEN
    FOR v_vacc IN SELECT * FROM jsonb_array_elements(p_vaccinations) LOOP
      v_animal_id := (v_vacc ->> 'animal_id')::text::uuid;
      IF NOT EXISTS (SELECT 1 FROM animals a WHERE a.id = v_animal_id AND a.farm_id = v_consultation.farm_id) THEN
        RAISE EXCEPTION 'Animal % does not belong to this farm', v_animal_id USING ERRCODE = '23514';
      END IF;
      v_milk_days := NULLIF(btrim(coalesce((v_vacc ->> 'withdrawal_days_milk')::text, ''), '"'), '')::integer;

      INSERT INTO animal_vaccinations (farm_id, animal_id, consultation_id, vaccine_name, batch_number, dose, vaccination_date, next_due_date, vaccinated_by)
      VALUES (
        v_consultation.farm_id, v_animal_id, v_consultation.id,
        btrim((v_vacc ->> 'vaccine_name')::text, '"'),
        nullif(btrim(coalesce((v_vacc ->> 'batch_number')::text, ''), '"'), ''),
        nullif(btrim(coalesce((v_vacc ->> 'dose')::text, ''), '"'), ''),
        COALESCE(NULLIF(btrim(coalesce((v_vacc ->> 'vaccination_date')::text, ''), '"'), '')::date, COALESCE(p_completed_at::date, CURRENT_DATE)),
        NULLIF(btrim(coalesce((v_vacc ->> 'next_due_date')::text, ''), '"'), '')::date,
        auth.uid()
      )
      RETURNING id INTO v_treat_id;

      INSERT INTO health_events (farm_id, animal_id, date, event_type, description, vet, status)
      VALUES (
        v_consultation.farm_id, v_animal_id,
        COALESCE(NULLIF(btrim(coalesce((v_vacc ->> 'vaccination_date')::text, ''), '"'), '')::date, COALESCE(p_completed_at::date, CURRENT_DATE)),
        'Vaccination',
        'Vaccination: ' || btrim((v_vacc ->> 'vaccine_name')::text, '"')
          || CASE WHEN coalesce((v_vacc ->> 'batch_number')::text, '') NOT IN ('', 'null')
                  THEN ' (batch ' || btrim(coalesce((v_vacc ->> 'batch_number')::text, ''), '"') || ')' ELSE '' END,
        v_vet_name,
        'Complete'
      )
      RETURNING id INTO v_event_id;
      v_health_event_ids := v_health_event_ids || v_event_id;

      IF v_milk_days IS NOT NULL AND v_milk_days > 0 THEN
        INSERT INTO animal_withdrawal_periods (farm_id, animal_id, withdrawal_type, starts_on, ends_on, source_type, source_id, source_table, consultation_id)
        VALUES (
          v_consultation.farm_id, v_animal_id, 'MILK',
          COALESCE(NULLIF(btrim(coalesce((v_vacc ->> 'vaccination_date')::text, ''), '"'), '')::date, COALESCE(p_completed_at::date, CURRENT_DATE)),
          COALESCE(NULLIF(btrim(coalesce((v_vacc ->> 'vaccination_date')::text, ''), '"'), '')::date, COALESCE(p_completed_at::date, CURRENT_DATE)) + v_milk_days,
          'VACCINATION', v_treat_id, 'animal_vaccinations', v_consultation.id
        )
        RETURNING id INTO v_withdrawal_id;
        v_withdrawal_ids := v_withdrawal_ids || v_withdrawal_id;
      END IF;
    END LOOP;
  END IF;

  -- Procedures -----------------------------------------------------------------
  IF p_procedures IS NOT NULL THEN
    FOR v_proc IN SELECT * FROM jsonb_array_elements(p_procedures) LOOP
      v_animal_id := (v_proc ->> 'animal_id')::text::uuid;
      IF NOT EXISTS (SELECT 1 FROM animals a WHERE a.id = v_animal_id AND a.farm_id = v_consultation.farm_id) THEN
        RAISE EXCEPTION 'Animal % does not belong to this farm', v_animal_id USING ERRCODE = '23514';
      END IF;
      INSERT INTO animal_procedures (farm_id, animal_id, consultation_id, procedure_type, procedure_date, outcome, notes, performed_by)
      VALUES (
        v_consultation.farm_id, v_animal_id, v_consultation.id,
        btrim((v_proc ->> 'procedure_type')::text, '"'),
        COALESCE(NULLIF(btrim(coalesce((v_proc ->> 'procedure_date')::text, ''), '"'), '')::date, COALESCE(p_completed_at::date, CURRENT_DATE)),
        CASE WHEN coalesce((v_proc ->> 'outcome')::text, '') NOT IN ('', 'null')
             THEN btrim(coalesce((v_proc ->> 'outcome')::text, 'PENDING'), '"')
             ELSE 'PENDING' END,
        nullif(btrim(coalesce((v_proc ->> 'notes')::text, ''), '"'), ''),
        auth.uid()
      );

      INSERT INTO health_events (farm_id, animal_id, date, event_type, description, vet, status)
      VALUES (
        v_consultation.farm_id, v_animal_id,
        COALESCE(NULLIF(btrim(coalesce((v_proc ->> 'procedure_date')::text, ''), '"'), '')::date, COALESCE(p_completed_at::date, CURRENT_DATE)),
        'Surgery',
        'Procedure: ' || btrim((v_proc ->> 'procedure_type')::text, '"')
          || CASE WHEN coalesce((v_proc ->> 'notes')::text, '') NOT IN ('', 'null')
                  THEN ' — ' || btrim(coalesce((v_proc ->> 'notes')::text, ''), '"') ELSE '' END,
        v_vet_name,
        'Complete'
      )
      RETURNING id INTO v_event_id;
      v_health_event_ids := v_health_event_ids || v_event_id;
    END LOOP;
  END IF;

  -- Lab tests ------------------------------------------------------------------
  IF p_lab_tests IS NOT NULL THEN
    FOR v_lab IN SELECT * FROM jsonb_array_elements(p_lab_tests) LOOP
      v_animal_id := (v_lab ->> 'animal_id')::text::uuid;
      IF NOT EXISTS (SELECT 1 FROM animals a WHERE a.id = v_animal_id AND a.farm_id = v_consultation.farm_id) THEN
        RAISE EXCEPTION 'Animal % does not belong to this farm', v_animal_id USING ERRCODE = '23514';
      END IF;
      INSERT INTO animal_lab_results (farm_id, animal_id, consultation_id, lab_name, sample_type, test_name, result_text, result_value, result_unit, is_abnormal, resulted_at, resulted_by)
      VALUES (
        v_consultation.farm_id, v_animal_id, v_consultation.id,
        nullif(btrim(coalesce((v_lab ->> 'lab_name')::text, ''), '"'), ''),
        nullif(btrim(coalesce((v_lab ->> 'sample_type')::text, ''), '"'), ''),
        btrim((v_lab ->> 'test_name')::text, '"'),
        nullif(btrim(coalesce((v_lab ->> 'result_text')::text, ''), '"'), ''),
        NULLIF(btrim(coalesce((v_lab ->> 'result_value')::text, ''), '"'), '')::numeric,
        nullif(btrim(coalesce((v_lab ->> 'result_unit')::text, ''), '"'), ''),
        CASE WHEN coalesce((v_lab ->> 'is_abnormal')::text, '') = 'true' THEN true
             WHEN coalesce((v_lab ->> 'is_abnormal')::text, '') = 'false' THEN false
             ELSE NULL END,
        CASE WHEN coalesce((v_lab ->> 'result_text')::text, '') NOT IN ('', 'null', '')
             THEN now() ELSE NULL END,
        auth.uid()
      );

      INSERT INTO health_events (farm_id, animal_id, date, event_type, description, vet, status)
      VALUES (
        v_consultation.farm_id, v_animal_id,
        COALESCE(p_completed_at::date, CURRENT_DATE),
        'Other',
        'Lab test: ' || btrim((v_lab ->> 'test_name')::text, '"')
          || CASE WHEN coalesce((v_lab ->> 'result_text')::text, '') NOT IN ('', 'null')
                  THEN ' — ' || btrim(coalesce((v_lab ->> 'result_text')::text, ''), '"') ELSE '' END,
        v_vet_name,
        'Complete'
      )
      RETURNING id INTO v_event_id;
      v_health_event_ids := v_health_event_ids || v_event_id;
    END LOOP;
  END IF;

  -- Follow-ups -----------------------------------------------------------------
  IF p_followups IS NOT NULL THEN
    FOR v_follow IN SELECT * FROM jsonb_array_elements(p_followups) LOOP
      v_animal_id := (v_follow ->> 'animal_id')::text::uuid;
      IF NOT EXISTS (SELECT 1 FROM animals a WHERE a.id = v_animal_id AND a.farm_id = v_consultation.farm_id) THEN
        RAISE EXCEPTION 'Animal % does not belong to this farm', v_animal_id USING ERRCODE = '23514';
      END IF;
      INSERT INTO animal_health_followups (farm_id, consultation_id, animal_id, assigned_vet_user_id, followup_type, due_date, instructions, status)
      VALUES (
        v_consultation.farm_id, v_consultation.id, v_animal_id,
        v_consultation.veterinarian_user_id,
        CASE WHEN coalesce((v_follow ->> 'followup_type')::text, '') NOT IN ('', 'null')
             THEN btrim(coalesce((v_follow ->> 'followup_type')::text, 'RECHECK'), '"')
             ELSE 'RECHECK' END,
        NULLIF(btrim(coalesce((v_follow ->> 'due_date')::text, ''), '"'), '')::date,
        nullif(btrim(coalesce((v_follow ->> 'instructions')::text, ''), '"'), ''),
        'PENDING'
      );
    END LOOP;
  END IF;

  -- Mark the consultation complete ---------------------------------------------
  UPDATE vet_consultations SET
    status = 'COMPLETED',
    completed_at = COALESCE(p_completed_at, now()),
    findings = COALESCE(p_findings, v_consultation.findings),
    updated_at = now()
  WHERE id = v_consultation.id
  RETURNING * INTO v_consultation;

  PERFORM log_vet_audit(
    'VET_CONSULTATION_COMPLETED',
    'vet_consultations',
    v_consultation.id,
    jsonb_build_object('status', 'SCHEDULED'),
    jsonb_build_object('status', 'COMPLETED', 'findings', v_consultation.findings),
    NULL
  );

  INSERT INTO vet_audit_logs (action, table_name, record_id, farm_id, veterinarian_user_id, new_value)
  VALUES (
    'CONSULTATION_COMPLETED',
    'vet_consultations',
    v_consultation.id,
    v_consultation.farm_id,
    v_consultation.veterinarian_user_id,
    jsonb_build_object(
      'diagnoses', coalesce(jsonb_array_length(p_diagnoses), 0),
      'treatments', coalesce(jsonb_array_length(p_treatments), 0),
      'vaccinations', coalesce(jsonb_array_length(p_vaccinations), 0),
      'procedures', coalesce(jsonb_array_length(p_procedures), 0),
      'lab_tests', coalesce(jsonb_array_length(p_lab_tests), 0),
      'followups', coalesce(jsonb_array_length(p_followups), 0)
    )
  );

  v_result := jsonb_build_object(
    'consultation_id', v_consultation.id,
    'health_event_ids', to_jsonb(v_health_event_ids),
    'withdrawal_period_ids', to_jsonb(v_withdrawal_ids),
    'animal_statuses', v_status_updates
  );

  IF p_client_request_id IS NOT NULL AND btrim(p_client_request_id) <> '' THEN
    INSERT INTO sync_idempotency (idempotency_key, entity, entity_id, status, response)
    VALUES (
      'vet_consultation_save:' || btrim(p_client_request_id),
      'vet_consultations',
      v_consultation.id,
      'SUCCESS',
      v_result
    ) ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  RETURN v_result;
END;
$$;
