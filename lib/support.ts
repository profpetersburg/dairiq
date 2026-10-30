import { supabase } from '@/lib/supabase';

// ---------------------------------------------------------------------------
// Marketplace support chat
// ---------------------------------------------------------------------------

export type SupportConversationStatus = 'AI' | 'WAITING_HUMAN' | 'HUMAN' | 'RESOLVED' | 'CLOSED';

export type SupportRequesterRole = 'SUPPLIER' | 'DRIVER' | 'FARM' | 'OTHER';

export type SupportCategory =
  | 'PAYOUT' | 'VERIFICATION' | 'ORDER' | 'DELIVERY'
  | 'LISTING' | 'PROMOTION' | 'ACCOUNT' | 'OTHER';

export type SupportConversation = {
  id: string;
  requester_user_id: string;
  requester_role: SupportRequesterRole;
  category: SupportCategory | null;
  status: SupportConversationStatus;
  ai_summary: string | null;
  assigned_admin_user_id: string | null;
  resolution: string | null;
  message_count: number;
  last_message_at: string;
  escalated_at: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
};

export type SupportMessage = {
  id: string;
  sender_role: 'USER' | 'AI' | 'ADMIN' | 'SYSTEM';
  sender_user_id: string | null;
  sender_name: string;
  body: string;
  created_at: string;
};

/** A support thread as the platform inbox returns it. */
export type SupportQueueRow = {
  id: string;
  requester_user_id: string;
  requester_role: SupportRequesterRole;
  requester_name: string;
  category: SupportCategory | null;
  status: SupportConversationStatus;
  ai_summary: string | null;
  assigned_admin_user_id: string | null;
  assigned_admin_name: string | null;
  resolution: string | null;
  message_count: number;
  last_message_at: string;
  escalated_at: string | null;
  resolved_at: string | null;
  created_at: string;
  last_message_preview: string | null;
};

export const SUPPORT_CATEGORIES: SupportCategory[] = [
  'PAYOUT', 'VERIFICATION', 'ORDER', 'DELIVERY',
  'LISTING', 'PROMOTION', 'ACCOUNT', 'OTHER',
];

export type SupportOverrideMode = 'AUTO' | 'ONLINE' | 'OFFLINE';

/** Who is reachable right now, and when the team is next back. */
export type SupportAvailability = {
  assistant_online: boolean;
  team_online: boolean;
  hours_start: number;
  hours_end: number;
  days: string;
  time_zone: string;
  override_mode: SupportOverrideMode;
  next_open_at: string | null;
};

/** Weekday numbers as stored, mapped to the i18n key suffix. */
export const SUPPORT_DAY_KEYS = ['1', '2', '3', '4', '5', '6', '7'] as const;

export function formatSupportDays(days: string): string {
  return days.split(',').filter(Boolean).join(',');
}

/** Reads availability from the database, so every viewer sees the same answer. */
export async function fetchSupportAvailability(): Promise<SupportAvailability> {
  const { data, error } = await supabase.rpc('support_availability');
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return row as SupportAvailability;
}

export async function setSupportHours(
  hoursStart: number,
  hoursEnd: number,
  days: string,
  timeZone = 'Africa/Nairobi',
  overrideMode: SupportOverrideMode = 'AUTO'
): Promise<void> {
  const { error } = await supabase.rpc('set_support_hours', {
    p_hours_start: hoursStart,
    p_hours_end: hoursEnd,
    p_days: days,
    p_time_zone: timeZone,
    p_override_mode: overrideMode,
  });
  if (error) throw error;
}

/** Whether the assistant is still answering this thread. */
export function supportIsWithAssistant(status: SupportConversationStatus): boolean {
  return status === 'AI';
}

export function supportStatusTone(status: SupportConversationStatus): string {
  switch (status) {
    case 'WAITING_HUMAN':
      return 'border-gold-500/30 bg-gold-50 text-gold-700';
    case 'HUMAN':
      return 'border-brand-200 bg-brand-50 text-brand-700';
    case 'RESOLVED':
      return 'border-leaf-200 bg-leaf-50 text-leaf-700';
    default:
      return 'border-border bg-muted text-muted-foreground';
  }
}

/** The caller's open support thread, created on first use. */
export async function openSupportConversation(): Promise<SupportConversation> {
  const { data, error } = await supabase.rpc('support_open_conversation');
  if (error) throw error;
  return data as SupportConversation;
}

export async function fetchSupportMessages(
  conversationId: string,
  limit = 100
): Promise<SupportMessage[]> {
  const { data, error } = await supabase.rpc('support_messages_list', {
    p_conversation_id: conversationId,
    p_limit: limit,
  });
  if (error) throw error;
  return (data ?? []) as SupportMessage[];
}

export async function sendSupportMessage(conversationId: string, body: string): Promise<string> {
  const { data, error } = await supabase.rpc('support_send_message', {
    p_conversation_id: conversationId,
    p_body: body,
  });
  if (error) throw error;
  return data as string;
}

/** Asks a DairiQ team member to join the conversation. */
export async function requestSupportHuman(
  conversationId: string,
  reason?: string
): Promise<SupportConversation> {
  const { data, error } = await supabase.rpc('support_request_human', {
    p_conversation_id: conversationId,
    p_reason: reason?.trim() || null,
  });
  if (error) throw error;
  return data as SupportConversation;
}

/**
 * Asks the assistant for its next reply. The assistant writes to the thread
 * itself, so the caller only needs to re-read the messages afterwards. Failures
 * are swallowed by the caller: a slow assistant must never block the chat.
 */
export async function runSupportAssistant(conversationId: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) return;

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  if (!supabaseUrl || !supabaseAnonKey) return;

  const response = await fetch(`${supabaseUrl}/functions/v1/support-agent`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
      apikey: supabaseAnonKey,
    },
    body: JSON.stringify({ conversationId }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(detail || 'The assistant could not reply');
  }
}

// ---------------------------------------------------------------------------
// Platform inbox
// ---------------------------------------------------------------------------

export async function fetchSupportQueue(): Promise<SupportQueueRow[]> {
  const { data, error } = await supabase.rpc('support_admin_queue');
  if (error) throw error;
  return (data ?? []) as SupportQueueRow[];
}

export async function adminReplySupport(conversationId: string, body: string): Promise<string> {
  const { data, error } = await supabase.rpc('support_admin_reply', {
    p_conversation_id: conversationId,
    p_body: body,
  });
  if (error) throw error;
  return data as string;
}

export async function adminTakeoverSupport(conversationId: string): Promise<SupportConversation> {
  const { data, error } = await supabase.rpc('support_admin_takeover', {
    p_conversation_id: conversationId,
  });
  if (error) throw error;
  return data as SupportConversation;
}

export async function adminResolveSupport(
  conversationId: string,
  resolution?: string
): Promise<SupportConversation> {
  const { data, error } = await supabase.rpc('support_admin_resolve', {
    p_conversation_id: conversationId,
    p_resolution: resolution?.trim() || null,
  });
  if (error) throw error;
  return data as SupportConversation;
}
