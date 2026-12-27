import type { Project } from '@/engine/schema';
import { uid } from '@/engine/utils';

const DB_NAME = 'kine-studio';
const DB_VERSION = 1;
export const PROJECTS_STORE = 'projects';
export const ASSETS_STORE = 'assets';

export interface ProjectRecord {
  id: string;
  project: Project;
  updatedAt: number;
  thumbnail: string | null;
}

export interface AssetRecord {
  id: string;
  name: string;
  type: string;
  size: number;
  blob: Blob;
  createdAt: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('This browser has no IndexedDB storage.'));
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(PROJECTS_STORE)) db.createObjectStore(PROJECTS_STORE, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(ASSETS_STORE)) db.createObjectStore(ASSETS_STORE, { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Could not open local storage.'));
      request.onblocked = () => reject(new Error('Local storage is blocked by another tab. Close other Kine tabs and try again.'));
    }).catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Storage request failed.'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Storage write failed.'));
    tx.onabort = () => reject(tx.error ?? new Error('Storage write was stopped.'));
  });
}

export async function listProjectRecords(): Promise<ProjectRecord[]> {
  const db = await openDb();
  const tx = db.transaction(PROJECTS_STORE, 'readonly');
  const records = await requestResult(tx.objectStore(PROJECTS_STORE).getAll() as IDBRequest<ProjectRecord[]>);
  return records.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getProjectRecord(id: string): Promise<ProjectRecord | undefined> {
  const db = await openDb();
  const tx = db.transaction(PROJECTS_STORE, 'readonly');
  return requestResult(tx.objectStore(PROJECTS_STORE).get(id) as IDBRequest<ProjectRecord | undefined>);
}

export async function saveProjectRecord(project: Project, thumbnail?: string | null): Promise<ProjectRecord> {
  const db = await openDb();
  const existing = await getProjectRecord(project.id);
  const record: ProjectRecord = {
    id: project.id,
    project,
    updatedAt: Date.now(),
    thumbnail: thumbnail === undefined ? existing?.thumbnail ?? null : thumbnail,
  };
  const tx = db.transaction(PROJECTS_STORE, 'readwrite');
  tx.objectStore(PROJECTS_STORE).put(record);
  await transactionDone(tx);
  return record;
}

export async function deleteProjectRecord(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(PROJECTS_STORE, 'readwrite');
  tx.objectStore(PROJECTS_STORE).delete(id);
  await transactionDone(tx);
}

export async function duplicateProjectRecord(id: string): Promise<ProjectRecord | null> {
  const source = await getProjectRecord(id);
  if (!source) return null;
  const clone = JSON.parse(JSON.stringify(source.project)) as Project;
  clone.id = uid('prj');
  clone.name = `${source.project.name} copy`.slice(0, 80);
  clone.meta = { ...clone.meta, source: 'duplicate' };
  const record: ProjectRecord = {
    id: clone.id,
    project: clone,
    updatedAt: Date.now(),
    thumbnail: source.thumbnail,
  };
  const db = await openDb();
  const tx = db.transaction(PROJECTS_STORE, 'readwrite');
  tx.objectStore(PROJECTS_STORE).put(record);
  await transactionDone(tx);
  return record;
}

/** Store a project from an import or link. Keeps the id when free; makes a new id on a clash. */
export async function saveImportedProject(project: Project, thumbnail?: string | null): Promise<ProjectRecord> {
  let id = project.id;
  if (await getProjectRecord(id)) {
    id = uid('prj');
  }
  const next: Project = { ...project, id };
  return saveProjectRecord(next, thumbnail ?? null);
}

export async function saveAssetBlob(blob: Blob, name: string, type: string, size: number): Promise<AssetRecord> {
  const record: AssetRecord = {
    id: uid('ast'),
    name,
    type,
    size,
    blob,
    createdAt: Date.now(),
  };
  const db = await openDb();
  const tx = db.transaction(ASSETS_STORE, 'readwrite');
  tx.objectStore(ASSETS_STORE).put(record);
  await transactionDone(tx);
  return record;
}

export async function getAssetRecord(id: string): Promise<AssetRecord | undefined> {
  const db = await openDb();
  const tx = db.transaction(ASSETS_STORE, 'readonly');
  return requestResult(tx.objectStore(ASSETS_STORE).get(id) as IDBRequest<AssetRecord | undefined>);
}

export async function getAssetBlob(id: string): Promise<Blob | null> {
  const record = await getAssetRecord(id);
  return record?.blob ?? null;
}
