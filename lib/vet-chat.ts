import { fetchVetFarmLabels } from '@/lib/vet';
import { supabase } from '@/lib/supabase';

export type VetConversation = {
  id: string;
  farm_id: string;
  veterinarian_user_id: string;
  created_by: string;
  animal_id: string | null;
  service_request_id: string | null;
  consultation_id: string | null;
  subject: string | null;
  last_message_at: string | null;
  updated_at: string;
  farms: { name: string } | null;
  animals: { tag: string; name: string } | null;
  veterinarian_profiles: { full_name: string | null; phone: string | null; photo_path: string | null } | null;
};

export type VetChatMessage = {
  id: string;
  conversation_id: string;
  sender_user_id: string;
  body: string | null;
  attachment_path: string | null;
  attachment_name: string | null;
  attachment_mime: string | null;
  attachment_size: number | null;
  created_at: string;
};

export type VetChatUnread = {
  conversation_id: string;
  unread: number;
};

export const MAX_CHAT_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export const CHAT_ATTACHMENT_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'audio/webm',
  'audio/mpeg',
  'audio/mp4',
] as const;

/** E.164-format WhatsApp click-to-chat deep link; works on web + mobile. */
export function whatsappVetLink(phone: string, farmName: string, vetName?: string, animalTag?: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  const e164 = digits.startsWith('0') ? `254${digits.slice(1)}` : digits;
  const vetPart = vetName ? `Hello Dr ${vetName.replace(/^Dr\.?\s*/i, '')}, ` : 'Hello, ';
  const text =
    `${vetPart}I am contacting you through DairiQ regarding my farm ${farmName}. ` +
    (animalTag ? `I would like veterinary assistance for animal ${animalTag}.` : 'I would like some veterinary assistance.');
  return `https://wa.me/${e164}?text=${encodeURIComponent(text)}`;
}

export async function fetchVetConversations(role: 'FARM' | 'VET'): Promise<VetConversation[]> {
  const userId = (await supabase.auth.getUser()).data.user?.id;
  if (!userId) throw new Error('Not signed in');

  let query = supabase
    .from('vet_conversations')
    .select(`
      id, farm_id, veterinarian_user_id, created_by, animal_id,
      service_request_id, consultation_id, subject, last_message_at, updated_at,
      farms(name),
      animals(tag, name)
    `)
    .order('last_message_at', { ascending: false, nullsFirst: false })
    .limit(100);

  query = role === 'FARM'
    ? query.in('farm_id', await accessibleFarmIds(userId))
    : query.eq('veterinarian_user_id', userId);

  const { data, error } = await query;
  if (error) throw error;
  const conversations = (data ?? []) as unknown as VetConversation[];
  if (role === 'FARM') return withVetProfiles(conversations);
  // Only resolve labels for conversations already visible under RLS. The RPC
  // independently restricts labels to the vet's farm relationships.
  try {
    const labels = await fetchVetFarmLabels(Array.from(new Set(conversations.map((c) => c.farm_id))));
    return conversations.map((c) => ({
      ...c,
      farms: labels.has(c.farm_id) ? { name: labels.get(c.farm_id)!.farm_name } : c.farms,
    }));
  } catch {
    return conversations; // Keep authorised messages accessible if labels fail.
  }
}

/** PostgREST cannot reliably embed profiles through the indirect auth.users FK,
 * so profiles are fetched in one batch and merged by veterinarian_user_id. */
async function withVetProfiles(conversations: VetConversation[]): Promise<VetConversation[]> {
  const vetIds = Array.from(new Set(conversations.map((c) => c.veterinarian_user_id)));
  if (vetIds.length === 0) return conversations;
  const { data, error } = await supabase
    .from('veterinarian_relationship_profiles')
    .select('user_id, full_name, phone, photo_path')
    .in('user_id', vetIds);
  if (error) throw error;
  const byId = new Map((data ?? []).map((p) => [p.user_id as string, p]));
  return conversations.map((c) => ({
    ...c,
    veterinarian_profiles: (byId.get(c.veterinarian_user_id) as VetConversation['veterinarian_profiles']) ?? null,
  }));
}

async function accessibleFarmIds(userId: string): Promise<string[]> {
  const [{ data: memberships }, { data: links }] = await Promise.all([
    supabase.from('farm_memberships').select('farm_id').eq('user_id', userId).eq('status', 'ACTIVE'),
    supabase.from('vet_service_requests').select('farm_id').eq('veterinarian_user_id', userId),
  ]);
  const ids = [
    ...(memberships ?? []).map((m) => m.farm_id as string),
    ...(links ?? []).map((l) => l.farm_id as string),
  ];
  return Array.from(new Set(ids));
}

export type VetContact = {
  vetUserId: string;
  vetName: string;
  phone: string | null;
  photoPath: string | null;
};

/** Authorised vets the farmer may contact: accepted links + accepted service requests. */
export async function fetchContactableVets(farmId: string): Promise<VetContact[]> {
  const [{ data: links, error: linksError }, { data: reqs, error: reqsError }] = await Promise.all([
    supabase
      .from('farm_veterinarians')
      .select('veterinarian_user_id')
      .eq('farm_id', farmId)
      .eq('status', 'ACCEPTED'),
    supabase
      .from('vet_service_requests')
      .select('veterinarian_user_id')
      .eq('farm_id', farmId)
      .eq('status', 'ACCEPTED'),
  ]);
  if (linksError) throw linksError;
  if (reqsError) throw reqsError;

  const vetIds = Array.from(new Set([
    ...(links ?? []).map((row) => row.veterinarian_user_id),
    ...(reqs ?? []).map((row) => row.veterinarian_user_id),
  ]));
  if (vetIds.length === 0) return [];

  // The relationship-scoped view exposes only contact-card fields to members
  // of farms that have an explicit vet link or accepted service request.
  const { data: profiles, error: profilesError } = await supabase
    .from('veterinarian_relationship_profiles')
    .select('user_id, full_name, phone, photo_path')
    .in('user_id', vetIds);
  if (profilesError) throw profilesError;

  return (profiles ?? []).map((profile) => ({
    vetUserId: profile.user_id,
    vetName: profile.full_name ?? '—',
    phone: profile.phone ?? null,
    photoPath: profile.photo_path ?? null,
  }));
}

export async function findOrCreateConversation(params: {
  farmId: string;
  vetUserId: string;
  animalId?: string | null;
  serviceRequestId?: string | null;
  consultationId?: string | null;
  subject?: string;
}): Promise<VetConversation> {
  const select = `
    id, farm_id, veterinarian_user_id, created_by, animal_id,
    service_request_id, consultation_id, subject, last_message_at, updated_at,
    farms(name),
    animals(tag, name)
  `;

  let query = supabase
    .from('vet_conversations')
    .select(select)
    .eq('farm_id', params.farmId)
    .eq('veterinarian_user_id', params.vetUserId);

  query = params.serviceRequestId ? query.eq('service_request_id', params.serviceRequestId) : query.is('service_request_id', null);
  query = params.consultationId ? query.eq('consultation_id', params.consultationId) : query.is('consultation_id', null);

  query = params.animalId
    ? query.eq('animal_id', params.animalId)
    : query.is('animal_id', null);

  const { data: existing, error: lookupError } = await query.maybeSingle();
  if (lookupError) throw lookupError;
  if (existing) return (await withVetProfiles([existing as unknown as VetConversation]))[0];

  const { data: created, error } = await supabase
    .from('vet_conversations')
    .insert({
      farm_id: params.farmId,
      veterinarian_user_id: params.vetUserId,
      animal_id: params.animalId ?? null,
      service_request_id: params.serviceRequestId ?? null,
      consultation_id: params.consultationId ?? null,
      subject: params.subject ?? null,
    })
    .select(select)
    .single();
  if (error) throw error;
  return (await withVetProfiles([created as unknown as VetConversation]))[0];
}

export async function fetchVetChatMessages(conversationId: string, limit = 200): Promise<VetChatMessage[]> {
  const { data, error } = await supabase
    .from('vet_chat_messages')
    .select('id, conversation_id, sender_user_id, body, attachment_path, attachment_name, attachment_mime, attachment_size, created_at')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return ((data ?? []) as VetChatMessage[]).reverse();
}

export async function sendVetChatMessage(params: {
  conversationId: string;
  body?: string;
  attachmentPath?: string;
  attachmentName?: string;
  attachmentMime?: string;
  attachmentSize?: number;
}): Promise<VetChatMessage> {
  const trimmed = params.body?.trim();
  const { data, error } = await supabase
    .from('vet_chat_messages')
    .insert({
      conversation_id: params.conversationId,
      body: trimmed || null,
      attachment_path: params.attachmentPath ?? null,
      attachment_name: params.attachmentName ?? null,
      attachment_mime: params.attachmentMime ?? null,
      attachment_size: params.attachmentSize ?? null,
    })
    .select('*')
    .single();
  if (error) throw error;
  return data as VetChatMessage;
}

export async function uploadVetChatAttachment(
  conversationId: string,
  file: File,
): Promise<{ path: string; name: string; mime: string; size: number }> {
  if (file.size > MAX_CHAT_ATTACHMENT_BYTES) {
    throw new Error('File is larger than 10 MB');
  }
  if (!CHAT_ATTACHMENT_MIME_TYPES.includes(file.type as (typeof CHAT_ATTACHMENT_MIME_TYPES)[number])) {
    throw new Error('Unsupported file type');
  }
  const userId = (await supabase.auth.getUser()).data.user?.id;
  if (!userId) throw new Error('Not signed in');

  const ext = file.name.includes('.') ? file.name.split('.').pop() : 'bin';
  const path = `${conversationId}/${userId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  const { error } = await supabase.storage
    .from('vet-chat-attachments')
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  return { path, name: file.name, mime: file.type, size: file.size };
}

export async function fetchVetChatAttachmentUrl(path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from('vet-chat-attachments').createSignedUrl(path, 300);
  if (error) return null;
  return data?.signedUrl ?? null;
}

/** One unread row per conversation message received after the last read. */
export async function fetchVetChatUnreadCounts(): Promise<Record<string, number>> {
  const { data: conversations } = await supabase.from('vet_conversations').select('id, last_message_at');
  const convIds = (conversations ?? []).map((c) => c.id as string);
  if (convIds.length === 0) return {};

  const { data: receipts } = await supabase
    .from('vet_chat_receipts')
    .select('message_id, read_at')
    .in('message_id',
      (await supabase.from('vet_chat_messages').select('id, conversation_id, created_at, sender_user_id')
        .in('conversation_id', convIds).order('created_at', { ascending: false }).limit(500)).data?.map((m) => m.id) ?? []
    );

  const readIds = new Set((receipts ?? []).filter((r) => r.read_at).map((r) => r.message_id as string));
  const { data: messages } = await supabase
    .from('vet_chat_messages')
    .select('id, conversation_id, created_at, sender_user_id')
    .in('conversation_id', convIds)
    .order('created_at', { ascending: false })
    .limit(500);

  const userId = (await supabase.auth.getUser()).data.user?.id;
  const unread: Record<string, number> = {};
  for (const m of messages ?? []) {
    if (m.sender_user_id === userId) continue;
    if (readIds.has(m.id as string)) continue;
    unread[m.conversation_id as string] = (unread[m.conversation_id as string] ?? 0) + 1;
  }
  return unread;
}

export async function markConversationRead(conversationId: string): Promise<void> {
  const userId = (await supabase.auth.getUser()).data.user?.id;
  if (!userId) return;
  const { data: messages } = await supabase
    .from('vet_chat_messages')
    .select('id, sender_user_id')
    .eq('conversation_id', conversationId)
    .neq('sender_user_id', userId)
    .order('created_at', { ascending: false })
    .limit(500);
  const targets = (messages ?? []).filter((m) => m.id);
  if (targets.length === 0) return;

  await supabase
    .from('vet_chat_receipts')
    .upsert(
      targets.map((m) => ({ message_id: m.id as string, user_id: userId, read_at: new Date().toISOString() })),
      { onConflict: 'message_id,user_id', ignoreDuplicates: false },
    );
}

/** Realtime stream of new messages for a conversation. Returns an unsubscribe fn. */
export function subscribeVetChatMessages(
  conversationId: string,
  onMessage: (message: VetChatMessage) => void,
): () => void {
  const channel = supabase
    .channel(`vet-chat-${conversationId}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'vet_chat_messages', filter: `conversation_id=eq.${conversationId}` },
      (payload) => onMessage(payload.new as VetChatMessage),
    )
    .subscribe();
  return () => { supabase.removeChannel(channel); };
}

