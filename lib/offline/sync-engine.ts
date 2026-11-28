import { getDB, getDeviceId, ENTITY_TABLES, CachedRecord, SyncQueueEntry, SyncOperation } from './db';
import { supabase } from '@/lib/supabase';

// ── UUID generator (works offline, no crypto.randomUUID dependency) ─────────

function uuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// ── Retry backoff schedule (seconds) ────────────────────────────────────────

const BACKOFF_SCHEDULE = [30, 60, 120, 300, 600];

function getBackoffDelay(retryCount: number): number {
  if (retryCount < BACKOFF_SCHEDULE.length) return BACKOFF_SCHEDULE[retryCount];
  return BACKOFF_SCHEDULE[BACKOFF_SCHEDULE.length - 1];
}

// ── Sync metadata helpers ──────────────────────────────────────────────────

export async function getLastSyncTimestamp(): Promise<string | null> {
  const db = getDB();
  const entry = await db.sync_meta.get('last_sync_timestamp');
  return entry?.value || null;
}

export async function setLastSyncTimestamp(ts: string): Promise<void> {
  const db = getDB();
  await db.sync_meta.put({ key: 'last_sync_timestamp', value: ts });
}

// ── Queue operations ─────────────────────────────────────────────────────────

export async function enqueueOperation(
  entity: string,
  entityId: string,
  operation: SyncOperation,
  payload: Record<string, any>,
): Promise<SyncQueueEntry> {
  const db = getDB();
  const deviceId = getDeviceId();
  const now = new Date().toISOString();
  const idempotencyKey = `${deviceId}:${entityId}:${operation}:${now}`;

  const entry: SyncQueueEntry = {
    id: uuid(),
    entity,
    entity_id: entityId,
    operation,
    payload,
    created_at: now,
    updated_at: now,
    device_id: deviceId,
    sync_status: 'PENDING',
    retry_count: 0,
    last_error: null,
    idempotency_key: idempotencyKey,
  };

  await db.sync_queue.add(entry);
  return entry;
}

export async function getPendingQueueCount(): Promise<number> {
  const db = getDB();
  return db.sync_queue.where('sync_status').anyOf(['PENDING', 'FAILED']).count();
}

export async function getPendingQueueEntries(): Promise<SyncQueueEntry[]> {
  const db = getDB();
  return db.sync_queue.where('sync_status').anyOf(['PENDING', 'FAILED']).sortBy('created_at');
}

// ── Local write helpers ─────────────────────────────────────────────────────

export async function upsertLocalRecord(
  entity: string,
  record: Record<string, any>,
  isDirty: boolean = true,
): Promise<void> {
  const db = getDB();
  const table = ENTITY_TABLES[entity] as keyof typeof db;
  if (!table) throw new Error(`Unknown entity: ${entity}`);
  const tbl = db[table] as any;

  const now = new Date().toISOString();
  const cached: CachedRecord = {
    id: record.id,
    farm_id: record.farm_id,
    data: record,
    version: (await tbl.get(record.id))?.version || 0,
    updated_at: now,
    server_updated_at: null,
    device_id: isDirty ? getDeviceId() : null,
    is_dirty: isDirty,
  };

  if (!isDirty) {
    cached.server_updated_at = record.updated_at || now;
  }

  await tbl.put(cached);
}

export async function deleteLocalRecord(entity: string, entityId: string): Promise<void> {
  const db = getDB();
  const table = ENTITY_TABLES[entity] as keyof typeof db;
  if (!table) throw new Error(`Unknown entity: ${entity}`);
  await (db[table] as any).delete(entityId);
}

export async function getLocalRecords<T = any>(entity: string, farmId: string): Promise<T[]> {
  const db = getDB();
  const table = ENTITY_TABLES[entity] as keyof typeof db;
  if (!table) throw new Error(`Unknown entity: ${entity}`);
  const cached = await (db[table] as any).where('farm_id').equals(farmId).toArray();
  return cached.map((c: any) => c.data) as T[];
}

export async function getLocalRecord<T = any>(entity: string, id: string): Promise<T | null> {
  const db = getDB();
  const table = ENTITY_TABLES[entity] as keyof typeof db;
  if (!table) throw new Error(`Unknown entity: ${entity}`);
  const cached = await (db[table] as any).get(id);
  return cached?.data as T || null;
}

// ── Offline mutation API ────────────────────────────────────────────────────

export async function offlineCreate(
  entity: string,
  data: Record<string, any>,
): Promise<{ id: string; queued: boolean }> {
  const id = data.id || uuid();
  const record = { ...data, id };
  await upsertLocalRecord(entity, record, true);
  await enqueueOperation(entity, id, 'CREATE', record);
  return { id, queued: true };
}

export async function offlineUpdate(
  entity: string,
  id: string,
  updates: Record<string, any>,
): Promise<{ id: string; queued: boolean }> {
  const existing = await getLocalRecord(entity, id);
  const merged = { ...(existing || {}), ...updates, id };
  await upsertLocalRecord(entity, merged, true);
  await enqueueOperation(entity, id, 'UPDATE', merged);
  return { id, queued: true };
}

export async function offlineDelete(
  entity: string,
  id: string,
  farmId: string,
): Promise<{ id: string; queued: boolean }> {
  await deleteLocalRecord(entity, id);
  await enqueueOperation(entity, id, 'DELETE', { id, farm_id: farmId });
  return { id, queued: true };
}

// ── Sync processing ─────────────────────────────────────────────────────────

export type SyncResult = {
  success: boolean;
  synced: number;
  failed: number;
  conflicts: number;
  serverChanges: number;
  error?: string;
};

let isSyncing = false;
let syncTimer: ReturnType<typeof setTimeout> | null = null;

export function isCurrentlySyncing(): boolean {
  return isSyncing;
}

export async function processSyncQueue(): Promise<SyncResult> {
  if (isSyncing) return { success: true, synced: 0, failed: 0, conflicts: 0, serverChanges: 0 };
  isSyncing = true;

  try {
    const db = getDB();
    const entries = await getPendingQueueEntries();
    if (entries.length === 0) {
      // Even with empty queue, pull server changes
      const serverChanges = await pullServerChanges();
      isSyncing = false;
      return { success: true, synced: 0, failed: 0, conflicts: 0, serverChanges };
    }

    let synced = 0;
    let failed = 0;
    let conflicts = 0;

    for (const entry of entries) {
      // Mark as syncing
      await db.sync_queue.update(entry.id, { sync_status: 'SYNCING', updated_at: new Date().toISOString() });

      try {
        const result = await sendMutationToServer(entry);

        if (result.success) {
          await db.sync_queue.update(entry.id, {
            sync_status: 'SYNCED',
            updated_at: new Date().toISOString(),
            last_error: null,
          });
          // Remove synced entries after server confirms
          await db.sync_queue.delete(entry.id);
          synced++;

          // Update local record with server version
          if (result.serverRecord && entry.operation !== 'DELETE') {
            await upsertLocalRecord(entry.entity, result.serverRecord, false);
          }
        } else if (result.conflict) {
          conflicts++;
          await db.sync_queue.update(entry.id, {
            sync_status: 'FAILED',
            retry_count: entry.retry_count + 1,
            last_error: 'Conflict detected — server has newer version',
            updated_at: new Date().toISOString(),
          });
        } else {
          failed++;
          const delay = getBackoffDelay(entry.retry_count);
          await db.sync_queue.update(entry.id, {
            sync_status: 'FAILED',
            retry_count: entry.retry_count + 1,
            last_error: result.error || 'Unknown error',
            updated_at: new Date().toISOString(),
          });
          scheduleRetry(delay);
        }
      } catch (err: any) {
        failed++;
        await db.sync_queue.update(entry.id, {
          sync_status: 'FAILED',
          retry_count: entry.retry_count + 1,
          last_error: String(err?.message || err),
          updated_at: new Date().toISOString(),
        });
        scheduleRetry(getBackoffDelay(entry.retry_count));
      }
    }

    // Pull server changes after pushing local changes
    const serverChanges = await pullServerChanges();

    isSyncing = false;
    return { success: failed === 0, synced, failed, conflicts, serverChanges };
  } catch (err: any) {
    isSyncing = false;
    return { success: false, synced: 0, failed: 0, conflicts: 0, serverChanges: 0, error: String(err?.message || err) };
  }
}

function scheduleRetry(delaySeconds: number): void {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    processSyncQueue().catch(() => {});
  }, delaySeconds * 1000);
}

// ── Send a single mutation to Supabase ──────────────────────────────────────

type MutationResult = {
  success: boolean;
  conflict?: boolean;
  error?: string;
  serverRecord?: Record<string, any>;
};

async function sendMutationToServer(entry: SyncQueueEntry): Promise<MutationResult> {
  const { entity, operation, payload, idempotency_key } = entry;

  // The consultation-save RPC enforces its own idempotency via client_request_id,
  // so bypass the generic sync_idempotency table for it.
  if (entity === 'vet_consultation_save') {
    const { error } = await supabase.rpc('save_vet_consultation', payload);
    if (error) return { success: false, error: error.message };
    return { success: true };
  }

  // Check if the server already processed this idempotency key
  const { data: existing } = await supabase
    .from('sync_idempotency')
    .select('id, status, response')
    .eq('idempotency_key', idempotency_key)
    .maybeSingle();

  if (existing) {
    // Already processed — return the stored result
    if (existing.status === 'SUCCESS') {
      return { success: true, serverRecord: existing.response };
    }
    return { success: false, error: 'Previously failed' };
  }

  // Version check for UPDATE — detect conflicts
  if (operation === 'UPDATE') {
    const { data: serverRecord, error: fetchError } = await supabase
      .from(entity)
      .select('version, updated_at')
      .eq('id', payload.id)
      .maybeSingle();

    if (!fetchError && serverRecord) {
      const localVersion = (await getLocalRecord(entity, payload.id))?.version || 0;
      if (serverRecord.version > localVersion) {
        // Conflict: server has a newer version
        return { success: false, conflict: true, error: 'Server has a newer version' };
      }
    }
  }

  let result;

  if (operation === 'CREATE') {
    const { data, error } = await supabase
      .from(entity)
      .insert({ ...payload, version: 1, device_id: entry.device_id })
      .select('*')
      .single();
    result = { data, error };
  } else if (operation === 'UPDATE') {
    const { data, error } = await supabase
      .from(entity)
      .update({ ...payload, version: (payload.version || 0) + 1, device_id: entry.device_id, updated_at: new Date().toISOString() })
      .eq('id', payload.id)
      .select('*')
      .single();
    result = { data, error };
  } else {
    // DELETE
    const { error } = await supabase.from(entity).delete().eq('id', payload.id);
    result = { data: null, error };
  }

  if (result.error) {
    // Record the failure in the idempotency table
    await supabase.from('sync_idempotency').insert({
      idempotency_key,
      entity,
      entity_id: payload.id,
      status: 'FAILED',
      response: { error: result.error.message },
    });
    return { success: false, error: result.error.message };
  }

  // Record success in the idempotency table
  await supabase.from('sync_idempotency').insert({
    idempotency_key,
    entity,
    entity_id: payload.id,
    status: 'SUCCESS',
    response: result.data || null,
  });

  return { success: true, serverRecord: result.data };
}

// ── Pull incremental server changes ─────────────────────────────────────────

async function pullServerChanges(): Promise<number> {
  const lastSync = await getLastSyncTimestamp();
  const db = getDB();
  let totalChanges = 0;

  for (const [entity, table] of Object.entries(ENTITY_TABLES)) {
    let query = supabase.from(entity).select('*');

    if (lastSync) {
      query = query.gt('updated_at', lastSync);
    } else {
      // First sync — pull recent data only (limit to prevent huge downloads)
      query = query.order('updated_at', { ascending: false }).limit(500);
    }

    const { data, error } = await query;
    if (error || !data) continue;

    for (const record of data) {
      const cached = await (db[table as keyof typeof db] as any).get(record.id);
      // Only update if server version is newer or we haven't modified locally
      if (!cached || !cached.is_dirty || (record.version || 0) >= (cached.version || 0)) {
        await upsertLocalRecord(entity, record, false);
        totalChanges++;
      }
    }
  }

  await setLastSyncTimestamp(new Date().toISOString());
  return totalChanges;
}

// ── Initial cache warm-up (called when user logs in) ────────────────────────

export async function warmUpCache(farmId: string): Promise<void> {
  const entities = ['animals', 'milk_records', 'health_events', 'breeding_events', 'farm_tasks', 'feed_inventory'];

  await Promise.all(
    entities.map(async (entity) => {
      const { data, error } = await supabase
        .from(entity)
        .select('*')
        .eq('farm_id', farmId)
        .order('updated_at', { ascending: false })
        .limit(200);

      if (!error && data) {
        for (const record of data) {
          await upsertLocalRecord(entity, record, false);
        }
      }
    })
  );

  await setLastSyncTimestamp(new Date().toISOString());
}

// ── Clear cache (on logout) ──────────────────────────────────────────────────

export async function clearLocalCache(): Promise<void> {
  const db = getDB();
  await Promise.all([
    db.animals.clear(),
    db.milk_records.clear(),
    db.health_events.clear(),
    db.breeding_events.clear(),
    db.farm_tasks.clear(),
    db.feed_inventory.clear(),
    db.sync_queue.clear(),
    db.sync_meta.clear(),
  ]);
}
