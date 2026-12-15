// VC-020 acceptance criteria for src/score/scanStore.ts beyond scanStore.test.ts: the shared
// contract (cap, LRU order, replace, remove, bytes), the failing IndexedDB open, the memoised
// browser store and hashFile. No IndexedDB in jsdom: a hand-written IDBFactory fake is used.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createMemoryScanStore,
  openIndexedDbScanStore,
  type SavedScan,
  type ScanStore,
} from './scanStore.ts';

const bytesOf = (...values: number[]) => new Uint8Array(values).buffer;
const entry = (id: string, savedAt: number, bytes = bytesOf(1, 2, 3)): SavedScan => ({
  id,
  name: `name-${id}`,
  savedAt,
  bytes,
});
const ids = async (store: ScanStore) => (await store.list()).map((info) => info.id);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

/** The rules every ScanStore follows (run against the memory store, as the spec asks). */
function contract(make: (cap?: number) => ScanStore) {
  it('list returns infos without a bytes field, newest savedAt first, whatever the put order', async () => {
    const store = make();
    await store.put(entry('mid', 20));
    await store.put(entry('old', 10));
    await store.put(entry('new', 30));
    const infos = await store.list();
    expect(infos.map((i) => i.id)).toEqual(['new', 'mid', 'old']);
    for (const info of infos) expect(info).not.toHaveProperty('bytes');
    expect(infos[0]).toEqual({ id: 'new', name: 'name-new', savedAt: 30 });
  });

  it('list of an empty store is empty', async () => {
    expect(await make().list()).toEqual([]);
  });

  it('put of an existing id replaces its name, savedAt and bytes (no duplicate)', async () => {
    const store = make();
    await store.put(entry('a', 1, bytesOf(1)));
    await store.put({ id: 'a', name: 'renamed', savedAt: 9, bytes: bytesOf(4, 5) });
    expect(await store.list()).toEqual([{ id: 'a', name: 'renamed', savedAt: 9 }]);
    expect(Array.from(new Uint8Array((await store.get('a'))!.bytes))).toEqual([4, 5]);
  });

  it('10 entries all stay (the default cap is 10)', async () => {
    const store = make();
    for (let i = 0; i < 10; i++) await store.put(entry(`s${i}`, i + 1));
    expect(await ids(store)).toHaveLength(10);
  });

  it('the put that makes 11 entries drops the oldest savedAt, even when it was put last', async () => {
    const store = make();
    for (let i = 0; i < 10; i++) await store.put(entry(`s${i}`, 100 + i));
    // The 11th put is itself the oldest: it is the one dropped.
    await store.put(entry('ancient', 1));
    const after = await ids(store);
    expect(after).toHaveLength(10);
    expect(after).not.toContain('ancient');
    expect(await store.get('ancient')).toBeUndefined();
  });

  it('the put that makes 11 entries drops the oldest of the earlier entries', async () => {
    const store = make();
    // Put out of savedAt order, so insertion order and savedAt order differ.
    const times = [50, 10, 90, 30, 70, 20, 80, 40, 60, 100];
    for (const t of times) await store.put(entry(`t${t}`, t));
    await store.put(entry('fresh', 200));
    const after = await ids(store);
    expect(after).toHaveLength(10);
    expect(after).not.toContain('t10');
    expect(after[0]).toBe('fresh');
    expect(await store.get('t10')).toBeUndefined();
  });

  it('re-putting an old entry with a new savedAt (a touch) protects it from the cap', async () => {
    const store = make();
    for (let i = 0; i < 10; i++) await store.put(entry(`s${i}`, i + 1));
    // s0 is the oldest; touching it makes s1 the least recently used.
    const s0 = (await store.get('s0'))!;
    await store.put({ ...s0, savedAt: 1000 });
    expect((await ids(store))[0]).toBe('s0');
    await store.put(entry('new', 2000));
    const after = await ids(store);
    expect(after).toHaveLength(10);
    expect(after).toContain('s0');
    expect(after).not.toContain('s1');
  });

  it('replacing an existing id when full drops nothing', async () => {
    const store = make();
    for (let i = 0; i < 10; i++) await store.put(entry(`s${i}`, i + 1));
    await store.put(entry('s5', 500));
    expect(await ids(store)).toHaveLength(10);
    expect(await ids(store)).toContain('s0');
  });

  it('honours a smaller cap', async () => {
    const store = make(2);
    await store.put(entry('a', 1));
    await store.put(entry('b', 2));
    await store.put(entry('c', 3));
    expect(await ids(store)).toEqual(['c', 'b']);
  });

  it('get returns the same bytes that were put, with id, name and savedAt', async () => {
    const store = make();
    const bytes = new Uint8Array(256).map((_, i) => i);
    await store.put({ id: 'bin', name: 'Ave Verum', savedAt: 42, bytes: bytes.slice().buffer });
    const got = await store.get('bin');
    expect(got).toMatchObject({ id: 'bin', name: 'Ave Verum', savedAt: 42 });
    expect(new Uint8Array(got!.bytes)).toEqual(bytes);
  });

  it('get of an unknown id resolves undefined', async () => {
    await expect(make().get('nope')).resolves.toBeUndefined();
  });

  it('remove deletes only that entry', async () => {
    const store = make();
    await store.put(entry('a', 1));
    await store.put(entry('b', 2));
    await store.remove('a');
    expect(await ids(store)).toEqual(['b']);
    expect(await store.get('a')).toBeUndefined();
  });

  it('remove of an unknown id resolves, on an empty and a non-empty store', async () => {
    const store = make();
    await expect(store.remove('ghost')).resolves.toBeUndefined();
    await store.put(entry('a', 1));
    await expect(store.remove('ghost')).resolves.toBeUndefined();
    expect(await ids(store)).toEqual(['a']);
  });
}

describe('VC-020 AC: store contract (memory store)', () => {
  contract(createMemoryScanStore);
});

/** An IDBFactory whose open request fires `error` asynchronously (optionally with no error object). */
function failingFactory({ withError = true } = {}) {
  const open = vi.fn(() => {
    const request = {
      error: withError ? new DOMException('blocked', 'UnknownError') : null,
      result: undefined,
      onerror: null as ((ev: Event) => void) | null,
      onsuccess: null,
      onupgradeneeded: null,
      onblocked: null,
    };
    setTimeout(() => request.onerror?.(new Event('error')));
    return request as unknown as IDBOpenDBRequest;
  });
  return { factory: { open } as unknown as IDBFactory, open };
}

describe('VC-020 AC: openIndexedDbScanStore', () => {
  it('returns null when the factory is undefined', () => {
    expect(openIndexedDbScanStore(undefined)).toBeNull();
    expect(openIndexedDbScanStore(undefined, 3)).toBeNull();
  });

  it('returns a store object when a factory is given', () => {
    const store = openIndexedDbScanStore(failingFactory().factory);
    expect(store).not.toBeNull();
    expect(typeof store!.list).toBe('function');
  });

  it('when the open fails, no method throws synchronously and every method rejects', async () => {
    const store = openIndexedDbScanStore(failingFactory().factory)!;
    const calls: Promise<unknown>[] = [];
    expect(() => {
      calls.push(store.list());
      calls.push(store.get('a'));
      calls.push(store.put(entry('a', 1)));
      calls.push(store.remove('a'));
    }).not.toThrow();
    for (const call of calls) await expect(call).rejects.toBeDefined();
  });

  it('still rejects when the failed request carries no error object', async () => {
    const store = openIndexedDbScanStore(failingFactory({ withError: false }).factory)!;
    await expect(store.list()).rejects.toBeDefined();
    await expect(store.put(entry('a', 1))).rejects.toBeDefined();
  });

  it('later calls after a failed open keep rejecting', async () => {
    const store = openIndexedDbScanStore(failingFactory().factory)!;
    await expect(store.list()).rejects.toBeDefined();
    await expect(store.get('a')).rejects.toBeDefined();
    await expect(store.remove('a')).rejects.toBeDefined();
  });

  it('opens lazily, once: database "vocal-coach", version 1', async () => {
    const { factory, open } = failingFactory();
    const store = openIndexedDbScanStore(factory)!;
    expect(open).not.toHaveBeenCalled();
    await Promise.allSettled([store.list(), store.get('a'), store.remove('a')]);
    await expect(store.list()).rejects.toBeDefined();
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('vocal-coach', 1);
  });
});

describe('VC-020 AC: getBrowserScanStore', () => {
  it('is null in jsdom, where there is no indexedDB, and stays memoised', async () => {
    const { getBrowserScanStore } = await import('./scanStore.ts');
    expect((globalThis as { indexedDB?: unknown }).indexedDB).toBeUndefined();
    expect(getBrowserScanStore()).toBeNull();
    expect(getBrowserScanStore()).toBeNull();
  });

  it('builds one memoised store from globalThis.indexedDB', async () => {
    const { factory, open } = failingFactory();
    vi.stubGlobal('indexedDB', factory);
    vi.resetModules();
    const { getBrowserScanStore } = await import('./scanStore.ts');
    const store = getBrowserScanStore();
    expect(store).not.toBeNull();
    expect(getBrowserScanStore()).toBe(store);
    // It uses the global factory: its (failing) open is what the methods report.
    await expect(store!.list()).rejects.toBeDefined();
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe('VC-020 AC: hashFile', () => {
  const load = async () => (await import('./scanStore.ts')).hashFile;

  it('the SHA-256 of "abc" is ba7816bf…15ad (lowercase hex, 64 chars)', async () => {
    const hashFile = await load();
    const hash = await hashFile(new File(['abc'], 'page.png'));
    expect(hash).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('hashes an empty file to the known empty digest', async () => {
    const hashFile = await load();
    expect(await hashFile(new File([], 'empty.pdf'))).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });

  it('depends on the bytes only, not the file name', async () => {
    const hashFile = await load();
    const a = await hashFile(new File(['same'], 'a.pdf'));
    const b = await hashFile(new File(['same'], 'b.png'));
    const c = await hashFile(new File(['other'], 'a.pdf'));
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it('returns undefined when crypto is missing entirely', async () => {
    const hashFile = await load();
    vi.stubGlobal('crypto', undefined);
    expect(await hashFile(new File(['abc'], 'a.png'))).toBeUndefined();
  });

  it('returns undefined when crypto.subtle is missing', async () => {
    const hashFile = await load();
    vi.stubGlobal('crypto', {});
    expect(await hashFile(new File(['abc'], 'a.png'))).toBeUndefined();
  });

  it('returns undefined when digest rejects or throws synchronously', async () => {
    const hashFile = await load();
    vi.stubGlobal('crypto', { subtle: { digest: () => Promise.reject(new Error('no')) } });
    expect(await hashFile(new File(['abc'], 'a.png'))).toBeUndefined();
    vi.stubGlobal('crypto', {
      subtle: {
        digest: () => {
          throw new Error('sync');
        },
      },
    });
    expect(await hashFile(new File(['abc'], 'a.png'))).toBeUndefined();
  });
});
