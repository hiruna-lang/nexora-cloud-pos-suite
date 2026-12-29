/**
 * Browser IndexedDB Outbox for POS-08 (Restricted Emergency Offline Cash Queue).
 * Stores ONLY eligible local CASH transactions temporarily while offline.
 * Never used as a primary database and strictly forbidden on Healthcare editions.
 */

const DB_NAME = 'nexora_offline_cash_queue_v1';
const STORE_NAME = 'pending_cash_sales';

export interface LocalOfflineCashEntry {
  clientQueueId: string;
  idempotencyKey: string;
  deviceId: string;
  branchId: string;
  warehouseId: string;
  terminalId: string;
  registerShiftId: string;
  recordedOfflineAt: string;
  paymentMethod: 'CASH';
  tenderedMinor: number;
  notes?: string;
  lines: Array<{
    variantId: string;
    variantName: string;
    quantityDecimal: string;
    unitPriceMinor: number;
  }>;
  localStatus: 'PENDING' | 'SYNCED' | 'CONFLICT' | 'REJECTED';
  lastError?: string;
}

export function getOrCreateOfflineDeviceId(): string {
  const key = 'nexora_terminal_device_id';
  const existing = window.localStorage.getItem(key);
  if (existing) return existing;
  const fresh = `DEV-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  window.localStorage.setItem(key, fresh);
  return fresh;
}

function openQueueDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'clientQueueId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB offline queue'));
  });
}

export async function enqueueLocalOfflineCashTx(entry: LocalOfflineCashEntry): Promise<void> {
  const db = await openQueueDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to enqueue offline cash sale'));
  });
  db.close();
}

export async function listLocalOfflineCashQueue(): Promise<LocalOfflineCashEntry[]> {
  const db = await openQueueDb();
  const rows = await new Promise<LocalOfflineCashEntry[]>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve((req.result as LocalOfflineCashEntry[]) ?? []);
    req.onerror = () => reject(req.error ?? new Error('Failed to read IndexedDB offline queue'));
  });
  db.close();
  return rows.sort((a, b) => b.recordedOfflineAt.localeCompare(a.recordedOfflineAt));
}

export async function updateLocalOfflineQueueEntry(
  clientQueueId: string,
  patch: Partial<Pick<LocalOfflineCashEntry, 'localStatus' | 'lastError'>>,
): Promise<void> {
  const db = await openQueueDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const getReq = store.get(clientQueueId);
    getReq.onsuccess = () => {
      const existing = getReq.result as LocalOfflineCashEntry | undefined;
      if (existing) {
        store.put({ ...existing, ...patch });
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to update offline queue entry'));
  });
  db.close();
}

export async function removeLocalOfflineQueueEntry(clientQueueId: string): Promise<void> {
  const db = await openQueueDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(clientQueueId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete offline queue entry'));
  });
  db.close();
}
