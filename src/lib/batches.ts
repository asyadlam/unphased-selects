// Local-only storage for batches, using the browser's IndexedDB.
// Photos stay on this device; nothing is sent over the network.

export type Photo = {
  id: string;
  name: string;
  type: string;
  blob: Blob;
};

export type Batch = {
  id: string;
  name: string;
  createdAt: string; // ISO date string
  photos: Photo[];
};

const DB_NAME = 'unphased-selects';
const STORE = 'batches';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveBatch(batch: Batch): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(batch);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function listBatches(): Promise<Batch[]> {
  const db = await openDb();
  const batches = await new Promise<Batch[]>((resolve, reject) => {
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
    req.onsuccess = () => resolve(req.result as Batch[]);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return batches.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export const ACCEPTED_TYPES = ['image/jpeg', 'image/png'];

export function newId(): string {
  return crypto.randomUUID();
}
