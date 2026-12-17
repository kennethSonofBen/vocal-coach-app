/** A scan result kept in the browser so it can be reopened without the OMR service. */
export interface SavedScan {
  /** SHA-256 of the source file (or a random id where hashing is unavailable). */
  id: string;
  /** Source file name without its extension, e.g. "Ave Verum". */
  name: string;
  /** When the entry was saved or last opened (ms since the epoch). */
  savedAt: number;
  /** The scanned `.mxl` (or MusicXML) bytes. */
  bytes: ArrayBuffer;
  /**
   * The bytes as scanned, set only once the entry has been edited (VC-045); without it, `bytes`
   * is the scan itself. "Revert to scan" puts these back.
   */
  original?: ArrayBuffer;
}

export type SavedScanInfo = Omit<SavedScan, 'bytes' | 'original'>;

export interface ScanStore {
  /** Entries newest `savedAt` first, without their bytes. */
  list(): Promise<SavedScanInfo[]>;
  get(id: string): Promise<SavedScan | undefined>;
  /** Adds or replaces the entry with this id, then drops the least recently used beyond the cap. */
  put(scan: SavedScan): Promise<void>;
  remove(id: string): Promise<void>;
}

const infoOf = ({ id, name, savedAt }: SavedScanInfo): SavedScanInfo => ({ id, name, savedAt });

/** A copy of the entry with its own buffers; `original` is left out when it is absent. */
const copyOf = ({ original, ...scan }: SavedScan): SavedScan => ({
  ...scan,
  bytes: scan.bytes.slice(0),
  ...(original && { original: original.slice(0) }),
});

/** Sorts newest `savedAt` first (stable for equal times). */
export function newestFirst<T extends SavedScanInfo>(infos: readonly T[]): T[] {
  return [...infos].sort((a, b) => b.savedAt - a.savedAt);
}

/** Ids to delete so that at most `cap` entries remain, oldest `savedAt` first to go. */
export function idsToDrop(infos: readonly SavedScanInfo[], cap: number): string[] {
  return newestFirst(infos)
    .slice(Math.max(0, cap))
    .map((info) => info.id);
}

/** A store kept in memory, following the same rules as the IndexedDB store. */
export function createMemoryScanStore(cap = 10): ScanStore {
  const entries = new Map<string, SavedScan>();
  return {
    list: () => Promise.resolve(newestFirst([...entries.values()]).map(infoOf)),
    get: (id) => {
      const scan = entries.get(id);
      return Promise.resolve(scan && copyOf(scan));
    },
    put: (scan) => {
      entries.set(scan.id, copyOf(scan));
      for (const id of idsToDrop([...entries.values()], cap)) entries.delete(id);
      return Promise.resolve();
    },
    remove: (id) => {
      entries.delete(id);
      return Promise.resolve();
    },
  };
}

const DB_NAME = 'vocal-coach';
const STORE = 'scans';

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/**
 * A store in IndexedDB (database `vocal-coach`, object store `scans`), or `null` without a
 * factory. The database opens on first use; if that fails, every method rejects.
 */
export function openIndexedDbScanStore(
  factory: IDBFactory | undefined,
  cap = 10,
): ScanStore | null {
  if (!factory) return null;
  let opened: Promise<IDBDatabase> | undefined;
  const db = () =>
    (opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(STORE, { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('IndexedDB could not be opened.'));
    }));
  const objectStore = async (mode: IDBTransactionMode) => {
    const tx = (await db()).transaction(STORE, mode);
    return { tx, store: tx.objectStore(STORE) };
  };

  return {
    async list() {
      const { store } = await objectStore('readonly');
      const all = (await requestResult(store.getAll())) as SavedScan[];
      return newestFirst(all).map(infoOf);
    },
    async get(id) {
      const { store } = await objectStore('readonly');
      return ((await requestResult(store.get(id))) as SavedScan | undefined) ?? undefined;
    },
    async put(scan) {
      const { tx, store } = await objectStore('readwrite');
      store.put(scan);
      const all = store.getAll();
      all.onsuccess = () => {
        for (const id of idsToDrop(all.result as SavedScan[], cap)) store.delete(id);
      };
      await transactionDone(tx);
    },
    async remove(id) {
      const { tx, store } = await objectStore('readwrite');
      store.delete(id);
      await transactionDone(tx);
    },
  };
}

let browserStore: ScanStore | null | undefined;

/** The app's store in this browser's IndexedDB, or `null` where IndexedDB does not exist. */
export function getBrowserScanStore(): ScanStore | null {
  if (browserStore === undefined) {
    const { indexedDB } = globalThis as { indexedDB?: IDBFactory };
    browserStore = openIndexedDbScanStore(indexedDB);
  }
  return browserStore;
}

/** Lowercase hex SHA-256 of the file's bytes, or `undefined` where `crypto.subtle` fails. */
export async function hashFile(file: Blob): Promise<string | undefined> {
  try {
    const subtle = (globalThis as { crypto?: Crypto }).crypto?.subtle;
    if (!subtle) return undefined;
    const digest = await subtle.digest('SHA-256', await file.arrayBuffer());
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return undefined;
  }
}
