import type { Rubric, StudentExamResult, TeacherProfile } from '../types';

const DB_NAME = 'sullam_offline_db_v1';
const DB_VERSION = 1;
const STORE_NAME = 'kv_store';

const KEYS = {
  rubrics: 'rubrics',
  results: 'results',
  profile: 'profile',
  queue: 'sync_queue',
  deletedRubrics: 'deleted_rubrics',
  deletedResults: 'deleted_results',
} as const;

export const REMOVED_TARGET_RUBRIC_TITLE = 'سلم التاريخ جديد';

export function normalizeRubricTitleText(title?: string): string {
  return String(title || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isRemovedTargetTitle(title?: string): boolean {
  return normalizeRubricTitleText(title) === REMOVED_TARGET_RUBRIC_TITLE;
}

export type OfflineMutation =
  | {
      id: string;
      type: 'save_rubric';
      payload: Rubric;
      createdAt: string;
    }
  | {
      id: string;
      type: 'delete_rubric';
      payload: { id: string };
      createdAt: string;
    }
  | {
      id: string;
      type: 'save_result';
      payload: StudentExamResult;
      createdAt: string;
    }
  | {
      id: string;
      type: 'delete_result';
      payload: { id: string };
      createdAt: string;
    }
  | {
      id: string;
      type: 'save_profile';
      payload: TeacherProfile;
      createdAt: string;
    };

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  let idbVal: T | null = null;
  const db = await openDb();
  if (db) {
    try {
      idbVal = await new Promise<T | null>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(key);
        req.onsuccess = () => resolve((req.result as T) ?? null);
        req.onerror = () => resolve(null);
      });
    } catch {
      idbVal = null;
    }
  }

  let lsVal: T | null = null;
  try {
    const raw = localStorage.getItem(`sullam_ls_${key}`);
    lsVal = raw ? (JSON.parse(raw) as T) : null;
  } catch {
    lsVal = null;
  }

  if (Array.isArray(idbVal)) {
    if (idbVal.length > 0) return idbVal;
    if (Array.isArray(lsVal) && lsVal.length > 0) return lsVal;
    return idbVal;
  }
  return idbVal ?? lsVal;
}

async function idbSet<T>(key: string, value: T): Promise<void> {
  const db = await openDb();
  if (db) {
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      // Ignore IDB failure and continue to localStorage backup
    }
  }

  try {
    localStorage.setItem(`sullam_ls_${key}`, JSON.stringify(value));
  } catch {
    // Ignore storage quota issues cleanly
  }
}

export async function loadLocalSnapshot(defaultProfile: TeacherProfile): Promise<{
  rubrics: Rubric[];
  results: StudentExamResult[];
  profile: TeacherProfile;
  queue: OfflineMutation[];
}> {
  const [storedRubrics, storedResults, storedProfile, storedQueue] =
    await Promise.all([
      idbGet<Rubric[]>(KEYS.rubrics),
      idbGet<StudentExamResult[]>(KEYS.results),
      idbGet<TeacherProfile>(KEYS.profile),
      idbGet<OfflineMutation[]>(KEYS.queue),
    ]);

  const cleanRubrics = Array.isArray(storedRubrics)
    ? storedRubrics.filter(
        (r) =>
          !String(r.id || '').startsWith('preset-') &&
          !isRemovedTargetTitle(r.title)
      )
    : [];

  return {
    rubrics: cleanRubrics,
    results: Array.isArray(storedResults) ? storedResults : [],
    profile: storedProfile || defaultProfile,
    queue: Array.isArray(storedQueue) ? storedQueue : [],
  };
}

export async function persistLocalRubrics(rubrics: Rubric[]): Promise<void> {
  const clean = rubrics.filter(
    (r) =>
      !String(r.id || '').startsWith('preset-') &&
      !isRemovedTargetTitle(r.title)
  );
  await idbSet(KEYS.rubrics, clean);
}

export async function persistLocalResults(
  results: StudentExamResult[]
): Promise<void> {
  await idbSet(KEYS.results, results);
}

export async function persistLocalProfile(
  profile: TeacherProfile
): Promise<void> {
  await idbSet(KEYS.profile, profile);
}

export async function getOfflineQueue(): Promise<OfflineMutation[]> {
  const q = await idbGet<OfflineMutation[]>(KEYS.queue);
  return Array.isArray(q) ? q : [];
}

export async function getDeletedRubricIds(): Promise<Set<string>> {
  const list = await idbGet<string[]>(KEYS.deletedRubrics);
  return new Set(Array.isArray(list) ? list : []);
}

export async function markRubricDeleted(id: string): Promise<void> {
  const set = await getDeletedRubricIds();
  set.add(id);
  await idbSet(KEYS.deletedRubrics, Array.from(set).slice(-200));
}

export async function unmarkRubricDeleted(id: string): Promise<void> {
  const set = await getDeletedRubricIds();
  if (set.delete(id)) {
    await idbSet(KEYS.deletedRubrics, Array.from(set));
  }
}

export async function getDeletedResultIds(): Promise<Set<string>> {
  const list = await idbGet<string[]>(KEYS.deletedResults);
  return new Set(Array.isArray(list) ? list : []);
}

export async function markResultDeleted(id: string): Promise<void> {
  const set = await getDeletedResultIds();
  set.add(id);
  await idbSet(KEYS.deletedResults, Array.from(set).slice(-300));
}

export async function enqueueOfflineMutation(
  mutation: Omit<OfflineMutation, 'id' | 'createdAt'>
): Promise<OfflineMutation[]> {
  const existing = await getOfflineQueue();
  const nextItem: OfflineMutation = {
    ...(mutation as OfflineMutation),
    id: `mut-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
  };

  // Deduplicate redundant profile/rubric/result updates cleanly
  let filtered = existing;
  if (nextItem.type === 'save_profile') {
    filtered = existing.filter((m) => m.type !== 'save_profile');
  } else if (nextItem.type === 'save_rubric') {
    filtered = existing.filter(
      (m) =>
        !(
          (m.type === 'save_rubric' || m.type === 'delete_rubric') &&
          m.payload.id === nextItem.payload.id
        )
    );
  } else if (nextItem.type === 'delete_rubric') {
    filtered = existing.filter(
      (m) =>
        !(
          (m.type === 'save_rubric' || m.type === 'delete_rubric') &&
          m.payload.id === nextItem.payload.id
        )
    );
  } else if (nextItem.type === 'save_result') {
    filtered = existing.filter(
      (m) => !(m.type === 'save_result' && m.payload.id === nextItem.payload.id)
    );
  } else if (nextItem.type === 'delete_result') {
    filtered = existing.filter(
      (m) =>
        !(
          (m.type === 'save_result' || m.type === 'delete_result') &&
          m.payload.id === nextItem.payload.id
        )
    );
  }

  const nextQueue = [...filtered, nextItem];
  await idbSet(KEYS.queue, nextQueue);
  return nextQueue;
}

export async function flushOfflineQueue(): Promise<{
  syncedCount: number;
  remainingQueue: OfflineMutation[];
}> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const remainingQueue = await getOfflineQueue();
    return { syncedCount: 0, remainingQueue };
  }

  const queue = await getOfflineQueue();
  if (queue.length === 0) {
    return { syncedCount: 0, remainingQueue: [] };
  }

  const remaining: OfflineMutation[] = [];
  let syncedCount = 0;

  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    try {
      let res: Response;
      if (item.type === 'save_rubric') {
        res = await fetch('/api/rubrics', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rubric: item.payload }),
        });
      } else if (item.type === 'delete_rubric') {
        res = await fetch(
          `/api/rubrics/${encodeURIComponent(item.payload.id)}`,
          { method: 'DELETE' }
        );
      } else if (item.type === 'save_result') {
        res = await fetch('/api/results', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ result: item.payload }),
        });
      } else if (item.type === 'delete_result') {
        res = await fetch(
          `/api/results/${encodeURIComponent(item.payload.id)}`,
          { method: 'DELETE' }
        );
      } else {
        res = await fetch('/api/profile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ profile: item.payload }),
        });
      }

      if (!res.ok) {
        remaining.push(item);
      } else {
        syncedCount += 1;
      }
    } catch {
      remaining.push(...queue.slice(i));
      break;
    }
  }

  await idbSet(KEYS.queue, remaining);
  return { syncedCount, remainingQueue: remaining };
}

export function upsertLocalRubricList(
  list: Rubric[],
  rubric: Rubric
): Rubric[] {
  const idx = list.findIndex((r) => r.id === rubric.id);
  if (idx >= 0) {
    return list.map((r, i) => (i === idx ? rubric : r));
  }
  return [rubric, ...list];
}

export function upsertLocalResultList(
  list: StudentExamResult[],
  result: StudentExamResult
): StudentExamResult[] {
  const idx = list.findIndex((r) => r.id === result.id);
  if (idx >= 0) {
    return list.map((r, i) => (i === idx ? result : r));
  }
  return [result, ...list];
}
