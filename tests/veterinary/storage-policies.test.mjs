import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('veterinary attachment storage is private and participant-scoped', async () => {
  const chat = await readFile(new URL('../../supabase/migrations/20261128211819_20261128210000_veterinary_phase5_chat.sql.sql', import.meta.url), 'utf8');
  const documents = await readFile(new URL('../../supabase/migrations/20261128204301_20261128170010_vet_documents_storage.sql.sql', import.meta.url), 'utf8');
  assert.match(chat, /'vet-chat-attachments',[\s\S]*?false[\s\S]*?10485760/i);
  assert.match(chat, /CREATE POLICY "vet_chat_attach_read"[\s\S]*?vet_conversations[\s\S]*?vet_has_farm_access/i);
  assert.match(chat, /CREATE POLICY "vet_chat_attach_upload"[\s\S]*?storage\.foldername\(name\)\)\[2\][\s\S]*?auth\.uid\(\)/i);
  assert.match(chat, /CREATE POLICY "vet_chat_attach_delete"[\s\S]*?auth\.uid\(\)/i);
  assert.match(documents, /'vet-documents',[\s\S]*?false[\s\S]*?10485760/i);
  assert.match(documents, /CREATE POLICY "vet_documents_select"[\s\S]*?current_vet_profile_id\(\)[\s\S]*?is_platform_super_admin\(\)/i);
});
