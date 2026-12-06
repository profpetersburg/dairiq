REVOKE ALL ON FUNCTION public.fail_vet_consultation_payment(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fail_vet_consultation_payment(uuid, jsonb) TO service_role;
