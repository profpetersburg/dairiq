import Dexie, { Table } from 'dexie';

// ── Types ──────────────────────────────────────────────────────────────────

export type SyncStatus = 'PENDING' | 'SYNCING' | 'SYNCED' | 'FAILED';

export type SyncOperation = 'CREATE' | 'UPDATE' | 'DELETE';

export type SyncQueueEntry = {
  id: string;
  entity: string;
  entity_id: string;
  operation: SyncOperation;
  payload: Record<string, any>;
  created_at: string;
  updated_at: string;
  device_id: string;
  sync_status: SyncStatus;
  retry_count: number;
  last_error: string | null;
  idempotency_key: string;
};

export type CachedRecord<T = any> = {
  id: string;
  farm_id: string;
  data: T;
  version: number;
  updated_at: string;
  server_updated_at: string | null;
  device_id: string | null;
  is_dirty: boolean;
};

export type SyncMeta = {
  key: string;
  value: any;
};

// ── Database ───────────────────────────────────────────────────────────────

class DairiQDB extends Dexie {
  animals!: Table<CachedRecord, string>;
  milk_records!: Table<CachedRecord, string>;
  health_events!: Table<CachedRecord, string>;
  breeding_events!: Table<CachedRecord, string>;
  farm_tasks!: Table<CachedRecord, string>;
  feed_inventory!: Table<CachedRecord, string>;
  sync_queue!: Table<SyncQueueEntry, string>;
  sync_meta!: Table<SyncMeta, string>;

  constructor() {
    super('dairiq_offline');
    this.version(1).stores({
      animals: 'id, farm_id, updated_at, server_updated_at, is_dirty',
      milk_records: 'id, farm_id, updated_at, server_updated_at, is_dirty',
      health_events: 'id, farm_id, updated_at, server_updated_at, is_dirty',
      breeding_events: 'id, farm_id, updated_at, server_updated_at, is_dirty',
      farm_tasks: 'id, farm_id, updated_at, server_updated_at, is_dirty',
      feed_inventory: 'id, farm_id, updated_at, server_updated_at, is_dirty',
      sync_queue: 'id, entity, entity_id, sync_status, created_at',
      sync_meta: 'key',
    });
  }
}

let dbInstance: DairiQDB | null = null;

export function getDB(): DairiQDB {
  if (typeof window === 'undefined') throw new Error('IndexedDB is only available in the browser');
  if (!dbInstance) {
    dbInstance = new DairiQDB();
  }
  return dbInstance;
}

// ── Device ID ──────────────────────────────────────────────────────────────

export function getDeviceId(): string {
  if (typeof window === 'undefined') return 'server';
  const stored = localStorage.getItem('dairiq_device_id');
  if (stored) return stored;
  const id = `dev_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  localStorage.setItem('dairiq_device_id', id);
  return id;
}

// ── Entity table mapping ───────────────────────────────────────────────────

export const ENTITY_TABLES: Record<string, keyof DairiQDB> = {
  animals: 'animals',
  milk_records: 'milk_records',
  health_events: 'health_events',
  breeding_events: 'breeding_events',
  farm_tasks: 'farm_tasks',
  feed_inventory: 'feed_inventory',
};
