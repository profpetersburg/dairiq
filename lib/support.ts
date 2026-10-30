import { supabase } from '@/lib/supabase';

// ---------------------------------------------------------------------------
// Marketplace support chat
//
// The conversation and ticket tables are closed to the browser: they carry
// internal notes and troubleshooting logs the requester must never receive.
// Everything below therefore reads through functions that return an explicit,
// safe set of columns.
// ---------------------------------------------------------------------------

export type SupportConversationStatus = 'AI' | 'WAITING_HUMAN' | 'HUMAN' | 'RESOLVED' | 'CLOSED';

/** The assistant only speaks while it still owns the thread. */
export function supportIsWithAssistantStatus(status: SupportConversationStatus): boolean {
  return status === 'AI';
}

export type SupportRequesterRole = 'SUPPLIER' | 'DRIVER' | 'FARM' | 'OTHER' | 'VISITOR';

/** Where a conversation began. Visitors arrive from the public landing page. */
export type SupportSource = 'APP' | 'LANDING';

/** The seven states the support team works in, derived from the stored status. */
export type SupportQueueState =
  | 'OPEN' | 'AWAITING_ASSIGNMENT' | 'ASSIGNED'
  | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';

export type SupportPriority = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export type SupportCategory =
  | 'PAYOUT' | 'VERIFICATION' | 'ORDER' | 'DELIVERY' | 'LISTING'
  | 'PROMOTION' | 'ACCOUNT' | 'FARM' | 'MARKETPLACE' | 'ORDERS'
  | 'PAYMENTS' | 'PAYOUTS' | 'SUBSCRIPTIONS' | 'TECHNICAL' | 'DATA' | 'OTHER';

export type SupportAudience = 'ALL' | 'FARM' | 'SUPPLIER' | 'DRIVER' | 'ADMIN';

/** The ticket as the person who raised it sees it. */
export type SupportConversation = {
  id: string;
  ticket_number: string | null;
  requester_role: SupportRequesterRole;
  category: SupportCategory | null;
  status: SupportConversationStatus;
  priority: SupportPriority;
  message_count: number;
  last_message_at: string;
  escalated_at: string | null;
  resolved_at: string | null;
  resolution: string | null;
  created_at: string;
  source?: SupportSource;
};

/** A landing-page visitor's thread, and what they chose to leave behind. */
export type SupportVisitorConversation = SupportConversation & {
  visitor_name: string | null;
  visitor_email: string | null;
  visitor_phone: string | null;
};

export type SupportMessage = {
  id: string;
  sender_role: 'USER' | 'AI' | 'ADMIN' | 'SYSTEM';
  sender_user_id: string | null;
  sender_name: string;
  body: string;
  created_at: string;
};

/** A ticket as the platform inbox returns it. */
export type SupportQueueRow = {
  id: string;
  ticket_number: string | null;
  requester_user_id: string | null;
  requester_role: SupportRequesterRole;
  source: SupportSource;
  requester_name: string;
  requester_email: string | null;
  requester_phone: string | null;
  category: SupportCategory | null;
  status: SupportConversationStatus;
  queue_state: SupportQueueState;
  priority: SupportPriority;
  ai_summary: string | null;
  escalated_reason: string | null;
  troubleshooting_log: string | null;
  assigned_admin_user_id: string | null;
  assigned_admin_name: string | null;
  resolution: string | null;
  message_count: number;
  last_message_at: string;
  escalated_at: string | null;
  first_response_at: string | null;
  resolved_at: string | null;
  created_at: string;
  age_minutes: number;
  last_message_preview: string | null;
};

/** One ticket in full, including the staff-only notes. */
export type SupportTicketDetail = SupportQueueRow & { internal_notes: string | null };

export type SupportAuditEntry = {
  id: string;
  actor_role: 'USER' | 'AI' | 'ADMIN' | 'SYSTEM';
  actor_name: string;
  action: string;
  detail: string | null;
  created_at: string;
};

export type SupportAgent = {
  user_id: string;
  full_name: string;
  email: string | null;
};

export type SupportKnowledgeArticle = {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  body: string;
  category: SupportCategory;
  audience: SupportAudience;
  keywords: string[];
  is_published: boolean;
  sort_order: number;
  updated_at: string;
};

/** The profile the assistant is given so it never asks for what DairiQ knows. */
export type SupportProfile = {
  user_id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  role: SupportRequesterRole;
  business_name: string | null;
  town: string | null;
  county: string | null;
  status: string | null;
  member_since: string | null;
  context: string | null;
};

export const SUPPORT_PRIORITIES: SupportPriority[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];

export const SUPPORT_QUEUE_STATES: SupportQueueState[] = [
  'OPEN', 'AWAITING_ASSIGNMENT', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED',
];

export const SUPPORT_AUDIENCES: SupportAudience[] = ['ALL', 'FARM', 'SUPPLIER', 'DRIVER'];

export const SUPPORT_KB_CATEGORIES: SupportCategory[] = [
  'ACCOUNT', 'FARM', 'MARKETPLACE', 'ORDERS', 'PAYMENTS', 'PAYOUTS',
  'SUBSCRIPTIONS', 'TECHNICAL', 'DATA', 'OTHER',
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

export function supportPriorityTone(priority: SupportPriority): string {
  switch (priority) {
    case 'CRITICAL':
      return 'border-danger-500/30 bg-danger-50 text-danger-700';
    case 'HIGH':
      return 'border-gold-500/30 bg-gold-50 text-gold-700';
    case 'MEDIUM':
      return 'border-brand-200 bg-brand-50 text-brand-700';
    default:
      return 'border-border bg-muted text-muted-foreground';
  }
}

export function supportQueueTone(state: SupportQueueState): string {
  switch (state) {
    case 'AWAITING_ASSIGNMENT':
      return 'border-gold-500/30 bg-gold-50 text-gold-700';
    case 'ASSIGNED':
    case 'IN_PROGRESS':
      return 'border-brand-200 bg-brand-50 text-brand-700';
    case 'RESOLVED':
      return 'border-leaf-200 bg-leaf-50 text-leaf-700';
    default:
      return 'border-border bg-muted text-muted-foreground';
  }
}

/** Ageing in whole minutes, rendered as a short phrase. */
export function formatAge(minutes: number): string {
  if (minutes < 60) return `${Math.max(0, Math.round(minutes))}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

// ---------------------------------------------------------------------------
// The person's own side
// ---------------------------------------------------------------------------

/** The caller's open support thread, created on first use. */
export async function openSupportConversation(): Promise<SupportConversation> {
  const { data, error } = await supabase.rpc('support_open_conversation');
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return row as SupportConversation;
}

/** Every ticket this person has raised, newest first. */
export async function fetchMySupportTickets(limit = 25): Promise<SupportConversation[]> {
  const { data, error } = await supabase.rpc('support_my_conversations', { p_limit: limit });
  if (error) throw error;
  return (data ?? []) as SupportConversation[];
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
  const row = Array.isArray(data) ? data[0] : data;
  return row as SupportConversation;
}

/** The caller's own profile, as the assistant is given it. */
export async function fetchSupportProfile(context?: string): Promise<SupportProfile | null> {
  const { data, error } = await supabase.rpc('support_profile', {
    p_context: context ?? null,
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return (row ?? null) as SupportProfile | null;
}

/**
 * Asks the assistant for its next reply. The assistant writes to the thread
 * itself, so the caller only needs to re-read the messages afterwards. Failures
 * are swallowed by the caller: a slow assistant must never block the chat.
 */
export async function runSupportAssistant(conversationId: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) return;
  await callSupportAgent({ conversationId, accessToken: session.access_token });
}

type AgentCall = {
  conversationId: string;
  accessToken?: string;
  tokenHash?: string;
};

async function callSupportAgent(call: AgentCall): Promise<void> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  if (!supabaseUrl || !supabaseAnonKey) return;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: supabaseAnonKey,
  };
  // A signed-in caller presents the session that owns the conversation; a visitor
  // presents the token their browser holds. The function decides which is which.
  if (call.accessToken) headers.Authorization = `Bearer ${call.accessToken}`;

  const response = await fetch(`${supabaseUrl}/functions/v1/support-agent`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      conversationId: call.conversationId,
      ...(call.tokenHash ? { mode: 'visitor', tokenHash: call.tokenHash } : {}),
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(detail || 'The assistant could not reply');
  }
}

// ---------------------------------------------------------------------------
// Landing-page visitors
//
// Someone who has not signed up has no account to scope a conversation to, so
// their thread is keyed to a random token the browser keeps. Only the hash of
// that token is ever sent, and the database matches on it, so one visitor cannot
// reach another visitor's conversation.
// ---------------------------------------------------------------------------

const VISITOR_TOKEN_KEY = 'dairiq.support.visitor';

/** The browser's visitor token, created on first use. */
export function supportVisitorToken(): string {
  if (typeof window === 'undefined') return '';
  let token = window.localStorage.getItem(VISITOR_TOKEN_KEY);
  if (!token) {
    const bytes = new Uint8Array(24);
    window.crypto.getRandomValues(bytes);
    token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    window.localStorage.setItem(VISITOR_TOKEN_KEY, token);
  }
  return token;
}

/** SHA-256 of the visitor token. The raw token never leaves the browser. */
export async function supportVisitorTokenHash(): Promise<string> {
  const token = supportVisitorToken();
  if (!token) return '';
  const digest = await window.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(token)
  );
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Whether this browser has already started a conversation with us. */
export function hasSupportVisitorThread(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(window.localStorage.getItem(VISITOR_TOKEN_KEY));
}

/** The visitor's open thread, created on first use. */
export async function startSupportVisitorConversation(
  contact?: { name?: string; email?: string; phone?: string }
): Promise<SupportVisitorConversation> {
  const { data, error } = await supabase.rpc('support_public_start', {
    p_token_hash: await supportVisitorTokenHash(),
    p_name: contact?.name?.trim() || null,
    p_email: contact?.email?.trim() || null,
    p_phone: contact?.phone?.trim() || null,
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return row as SupportVisitorConversation;
}

export async function fetchSupportVisitorConversation(
  conversationId: string
): Promise<SupportVisitorConversation | null> {
  const { data, error } = await supabase.rpc('support_public_conversation', {
    p_conversation_id: conversationId,
    p_token_hash: await supportVisitorTokenHash(),
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return (row ?? null) as SupportVisitorConversation | null;
}

export async function fetchSupportVisitorMessages(
  conversationId: string,
  limit = 200
): Promise<SupportMessage[]> {
  const { data, error } = await supabase.rpc('support_public_thread', {
    p_conversation_id: conversationId,
    p_token_hash: await supportVisitorTokenHash(),
    p_limit: limit,
  });
  if (error) throw error;
  return (data ?? []) as SupportMessage[];
}

export async function sendSupportVisitorMessage(
  conversationId: string,
  body: string
): Promise<string> {
  const { data, error } = await supabase.rpc('support_public_send', {
    p_conversation_id: conversationId,
    p_token_hash: await supportVisitorTokenHash(),
    p_body: body,
  });
  if (error) throw error;
  return data as string;
}

/** Leaves a way for the team to follow up on an escalated visitor thread. */
export async function saveSupportVisitorContact(
  conversationId: string,
  contact: { name?: string; email?: string; phone?: string }
): Promise<void> {
  const { error } = await supabase.rpc('support_public_contact', {
    p_conversation_id: conversationId,
    p_token_hash: await supportVisitorTokenHash(),
    p_name: contact.name?.trim() || null,
    p_email: contact.email?.trim() || null,
    p_phone: contact.phone?.trim() || null,
  });
  if (error) throw error;
}

/** Asks the assistant for its next reply on a visitor's thread. */
export async function runSupportVisitorAssistant(conversationId: string): Promise<void> {
  await callSupportAgent({
    conversationId,
    tokenHash: await supportVisitorTokenHash(),
  });
}

/** Asks a DairiQ team member to join a visitor's conversation. */
export async function requestSupportVisitorHuman(
  conversationId: string,
  reason?: string
): Promise<SupportVisitorConversation> {
  const { data, error } = await supabase.rpc('support_public_request_human', {
    p_conversation_id: conversationId,
    p_token_hash: await supportVisitorTokenHash(),
    p_reason: reason?.trim() || null,
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return row as SupportVisitorConversation;
}

// ---------------------------------------------------------------------------
// Platform inbox
// ---------------------------------------------------------------------------

export async function fetchSupportQueue(scope: 'ACTIVE' | 'ALL' | 'CLOSED' = 'ACTIVE'): Promise<SupportQueueRow[]> {
  const { data, error } = await supabase.rpc('support_admin_queue', { p_scope: scope });
  if (error) throw error;
  return (data ?? []) as SupportQueueRow[];
}

export async function fetchSupportTicket(conversationId: string): Promise<SupportTicketDetail | null> {
  const { data, error } = await supabase.rpc('support_admin_conversation', {
    p_conversation_id: conversationId,
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return (row ?? null) as SupportTicketDetail | null;
}

export async function fetchSupportAudit(
  conversationId: string,
  limit = 100
): Promise<SupportAuditEntry[]> {
  const { data, error } = await supabase.rpc('support_audit_list', {
    p_conversation_id: conversationId,
    p_limit: limit,
  });
  if (error) throw error;
  return (data ?? []) as SupportAuditEntry[];
}

export async function fetchSupportAgents(): Promise<SupportAgent[]> {
  const { data, error } = await supabase.rpc('support_admin_agents');
  if (error) throw error;
  return (data ?? []) as SupportAgent[];
}

export async function adminReplySupport(conversationId: string, body: string): Promise<string> {
  const { data, error } = await supabase.rpc('support_admin_reply', {
    p_conversation_id: conversationId,
    p_body: body,
  });
  if (error) throw error;
  return data as string;
}

export async function adminTakeoverSupport(conversationId: string): Promise<void> {
  const { error } = await supabase.rpc('support_admin_takeover', {
    p_conversation_id: conversationId,
  });
  if (error) throw error;
}

export async function adminResolveSupport(
  conversationId: string,
  resolution?: string
): Promise<void> {
  const { error } = await supabase.rpc('support_admin_resolve', {
    p_conversation_id: conversationId,
    p_resolution: resolution?.trim() || null,
  });
  if (error) throw error;
}

export async function adminSetSupportStatus(
  conversationId: string,
  status: SupportConversationStatus
): Promise<void> {
  const { error } = await supabase.rpc('support_admin_set_status', {
    p_conversation_id: conversationId,
    p_status: status,
  });
  if (error) throw error;
}

export async function adminAssignSupport(
  conversationId: string,
  adminUserId: string
): Promise<void> {
  const { error } = await supabase.rpc('support_admin_assign', {
    p_conversation_id: conversationId,
    p_admin_user_id: adminUserId,
  });
  if (error) throw error;
}

export async function adminSetSupportPriority(
  conversationId: string,
  priority: SupportPriority
): Promise<void> {
  const { error } = await supabase.rpc('support_admin_priority', {
    p_conversation_id: conversationId,
    p_priority: priority,
  });
  if (error) throw error;
}

export async function adminAddSupportNote(conversationId: string, note: string): Promise<void> {
  const { error } = await supabase.rpc('support_admin_note', {
    p_conversation_id: conversationId,
    p_note: note,
  });
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Knowledge base
// ---------------------------------------------------------------------------

export async function fetchSupportArticles(): Promise<SupportKnowledgeArticle[]> {
  const { data, error } = await supabase.rpc('support_kb_list');
  if (error) throw error;
  return (data ?? []) as SupportKnowledgeArticle[];
}

export type SupportArticleInput = {
  id?: string | null;
  title: string;
  summary: string;
  body: string;
  category: SupportCategory;
  audience: SupportAudience;
  keywords: string;
  is_published: boolean;
  sort_order: number;
};

export async function saveSupportArticle(input: SupportArticleInput): Promise<string> {
  const { data, error } = await supabase.rpc('support_kb_upsert', {
    p_id: input.id ?? null,
    p_title: input.title.trim(),
    p_summary: input.summary.trim() || null,
    p_body: input.body.trim(),
    p_category: input.category,
    p_audience: input.audience,
    p_keywords: input.keywords,
    p_is_published: input.is_published,
    p_sort_order: input.sort_order,
  });
  if (error) throw error;
  return data as string;
}

export async function deleteSupportArticle(id: string): Promise<void> {
  const { error } = await supabase.rpc('support_kb_delete', { p_id: id });
  if (error) throw error;
}
