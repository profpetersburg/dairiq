import { supabase } from '@/lib/supabase';
import { offlineCreate, offlineUpdate, offlineDelete, getLocalRecords, upsertLocalRecord, warmUpCache, clearLocalCache } from './sync-engine';
import { getDB, ENTITY_TABLES } from './db';

// ── Online/offline detection ────────────────────────────────────────────────

export function isOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine;
}

// ── Entity type ─────────────────────────────────────────────────────────────

export type EntityName = keyof typeof ENTITY_TABLES;

// ── Read: try server first, fall back to local cache ─────────────────────────

export async function fetchRecords<T = any>(
  entity: EntityName,
  farmId: string,
  options?: { select?: string; limit?: number; orderBy?: string; ascending?: boolean },
): Promise<{ data: T[]; fromCache: boolean }> {
  if (isOnline()) {
    try {
      let query = supabase.from(entity).select(options?.select || '*').eq('farm_id', farmId);
      if (options?.limit) query = query.limit(options.limit);
      if (options?.orderBy) query = query.order(options.orderBy, { ascending: options.ascending ?? false });

      const { data, error } = await query;
      if (!error && data) {
        // Warm the cache with fresh server data
        for (const record of data) {
          await upsertLocalRecord(entity, record, false);
        }
        return { data: data as T[], fromCache: false };
      }
    } catch {}
  }

  // Offline or network error — read from IndexedDB
  const localData = await getLocalRecords<T>(entity, farmId);
  return { data: localData, fromCache: true };
}

// ── Create: write to server if online, queue locally if offline ──────────────

export async function createRecord(
  entity: EntityName,
  data: Record<string, any>,
): Promise<{ id: string; data: Record<string, any> | null; queued: boolean; error: string | null }> {
  if (isOnline()) {
    try {
      const { data: result, error } = await supabase
        .from(entity)
        .insert(data)
        .select('*')
        .single();

      if (!error && result) {
        await upsertLocalRecord(entity, result, false);
        return { id: result.id, data: result, queued: false, error: null };
      }
      // If error is network-related, fall through to offline
      if (error && !isNetworkError(error)) {
        return { id: '', data: null, queued: false, error: error.message };
      }
    } catch {}
  }

  // Offline path
  const { id, queued } = await offlineCreate(entity, data);
  return { id, data: { ...data, id }, queued, error: null };
}

// ── Update: write to server if online, queue locally if offline ──────────────

export async function updateRecord(
  entity: EntityName,
  id: string,
  updates: Record<string, any>,
): Promise<{ data: Record<string, any> | null; queued: boolean; error: string | null }> {
  if (isOnline()) {
    try {
      const { data: result, error } = await supabase
        .from(entity)
        .update({ ...updates, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select('*')
        .single();

      if (!error && result) {
        await upsertLocalRecord(entity, result, false);
        return { data: result, queued: false, error: null };
      }
      if (error && !isNetworkError(error)) {
        return { data: null, queued: false, error: error.message };
      }
    } catch {}
  }

  // Offline path
  await offlineUpdate(entity, id, updates);
  return { data: { ...updates, id }, queued: true, error: null };
}

// ── Delete: delete on server if online, queue locally if offline ──────────────

export async function deleteRecord(
  entity: EntityName,
  id: string,
  farmId: string,
): Promise<{ queued: boolean; error: string | null }> {
  if (isOnline()) {
    try {
      const { error } = await supabase.from(entity).delete().eq('id', id);
      if (!error) {
        const db = getDB();
        const table = ENTITY_TABLES[entity] as keyof typeof db;
        await (db[table] as any).delete(id);
        return { queued: false, error: null };
      }
      if (!isNetworkError(error)) {
        return { queued: false, error: error.message };
      }
    } catch {}
  }

  // Offline path
  await offlineDelete(entity, id, farmId);
  return { queued: true, error: null };
}

// ── Helper: detect network errors ───────────────────────────────────────────

function isNetworkError(error: any): boolean {
  const msg = (error?.message || '').toLowerCase();
  return (
    msg.includes('network') ||
    msg.includes('fetch') ||
    msg.includes('failed to fetch') ||
    msg.includes('timeout') ||
    msg.includes('err_connection') ||
    msg.includes('offline')
  );
}

// ── Re-export cache management ──────────────────────────────────────────────

export { warmUpCache, clearLocalCache };
