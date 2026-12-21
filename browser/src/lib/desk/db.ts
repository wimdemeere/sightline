import type { Bookmark, Stroke, Take, TransportMark } from "@/lib/desk/types";

export const clipBlobs = new Map<string, Blob>();
const DB_NAME = "sightline";
const DB_VERSION = 1;

export type StoredClip = {
  id: string;
  name: string;
  blob: Blob;
  duration: number;
  width: number;
  height: number;
  fps: number;
  createdAt: number;
};

export type StoredTake = {
  id: string;
  clipId: string;
  blob: Blob;
  marks: TransportMark[];
  durationMs: number;
  createdAt: number;
  linked: boolean;
  sync: { p: number; s: number } | null;
  secondaryId: string | null;
};

export type DeskDoc = {
  id: "desk";
  strokes: Stroke[];
  bookmarks: Bookmark[];
  samples: Record<string, unknown>;
  primaryId: string | null;
  secondaryId: string | null;
  finishedIds: string[];
};

function openDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("clips")) db.createObjectStore("clips", { keyPath: "id" });
      if (!db.objectStoreNames.contains("takes")) db.createObjectStore("takes", { keyPath: "id" });
      if (!db.objectStoreNames.contains("desk")) db.createObjectStore("desk", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function requestToPromise<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(
  name: "clips" | "takes" | "desk",
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
) {
  const db = await openDb();
  try {
    const tx = db.transaction(name, mode);
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    const value = await requestToPromise(run(tx.objectStore(name)));
    await done;
    return value;
  } finally {
    db.close();
  }
}

export function saveClip(clip: StoredClip) {
  return withStore("clips", "readwrite", (store) => store.put(clip));
}

export function deleteStoredClip(id: string) {
  return withStore("clips", "readwrite", (store) => store.delete(id));
}

export function loadClips() {
  return withStore("clips", "readonly", (store) => store.getAll() as IDBRequest<StoredClip[]>);
}

export function saveTake(take: StoredTake) {
  return withStore("takes", "readwrite", (store) => store.put(take));
}

export function deleteStoredTake(id: string) {
  return withStore("takes", "readwrite", (store) => store.delete(id));
}

export function loadTakes() {
  return withStore("takes", "readonly", (store) => store.getAll() as IDBRequest<StoredTake[]>);
}

export function saveDesk(doc: DeskDoc) {
  return withStore("desk", "readwrite", (store) => store.put(doc));
}

export async function loadDesk() {
  const doc = await withStore("desk", "readonly", (store) => store.get("desk") as IDBRequest<DeskDoc | undefined>);
  return doc ?? null;
}

export function emptyDesk(): DeskDoc {
  return { id: "desk", strokes: [], bookmarks: [], samples: {}, primaryId: null, secondaryId: null, finishedIds: [] };
}

export function takeFromStored(row: StoredTake, audioUrl: string): Take {
  return {
    id: row.id,
    clipId: row.clipId,
    audioUrl,
    marks: row.marks,
    durationMs: row.durationMs,
    createdAt: row.createdAt,
    linked: row.linked,
    sync: row.sync,
    secondaryId: row.secondaryId,
  };
}
