-- Storage access regression tests for veterinary evidence and chat attachments.
-- Runs against the disposable Supabase database only.

BEGIN;
SET LOCAL search_path = public, storage, extensions;
SELECT plan(6);

SELECT is((SELECT public FROM storage.buckets WHERE id = 'vet-chat-attachments'), false,
  'vet chat attachments bucket is private');
SELECT is((SELECT public FROM storage.buckets WHERE id = 'vet-documents'), false,
  'vet application documents bucket is private');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_policies
  WHERE schemaname = 'storage' AND tablename = 'objects'
    AND policyname = 'vet_chat_attach_read'
    AND qual LIKE '%vet_conversations%'
    AND qual LIKE '%vet_has_farm_access%'
), 'chat attachment reads require an authorised conversation participant');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_policies
  WHERE schemaname = 'storage' AND tablename = 'objects'
    AND policyname = 'vet_chat_attach_upload'
    AND with_check LIKE '%auth.uid()%'
    AND with_check LIKE '%vet_conversations%'
), 'chat attachment uploads are user-folder and conversation scoped');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_policies
  WHERE schemaname = 'storage' AND tablename = 'objects'
    AND policyname = 'vet_chat_attach_delete'
    AND qual LIKE '%auth.uid()%'
), 'chat attachment deletion is limited to the uploading user folder');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_policies
  WHERE schemaname = 'storage' AND tablename = 'objects'
    AND policyname = 'vet_documents_select'
    AND qual LIKE '%current_vet_profile_id%'
    AND qual LIKE '%is_platform_admin%'
), 'vet document reads are limited to the owner and authorised platform reviewers');

SELECT * FROM finish();
ROLLBACK;
