import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createMemoryScanStore,
  getBrowserScanStore,
  hashFile,
  idsToDrop,
  openIndexedDbScanStore,
  type SavedScan,
  type ScanStore,
} from './scanStore.ts';

const bytesOf = (...values: number[]) => new Uint8Array(values).buffer;
const scan = (id: string, savedAt: number, bytes = bytesOf(1, 2, 3)): SavedScan => ({
  id,
  name: `name-${id}`,
  savedAt,
  bytes,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('idsToDrop', () => {
  it('drops the oldest entries beyond the cap', () => {
    const infos = [scan('a', 3), scan('b', 1), scan('c', 2)];
    expect(idsToDrop(infos, 2)).toEqual(['b']);
    expect(idsToDrop(infos, 3)).toEqual([]);
    expect(idsToDrop(infos, 0)).toEqual(['a', 'c', 'b']);
  });
});

/** Rules every ScanStore follows. */
function contract(make: (cap?: number) => ScanStore) {
  it('lists newest first, without bytes', async () => {
    const store = make();
    await store.put(scan('old', 1));
    await store.put(scan('new', 2));
    expect(await store.list()).toEqual([
      { id: 'new', name: 'name-new', savedAt: 2 },
      { id: 'old', name: 'name-old', savedAt: 1 },
    ]);
  });

  it('put of an existing id replaces it', async () => {
    const store = make();
    await store.put(scan('a', 1));
    await store.put(scan('a', 5));
    expect(await store.list()).toEqual([{ id: 'a', name: 'name-a', savedAt: 5 }]);
  });

  it('the 11th entry pushes out the oldest', async () => {
    const store = make();
    for (let i = 0; i < 11; i++) await store.put(scan(`s${i}`, 100 - i));
    const ids = (await store.list()).map((info) => info.id);
    expect(ids).toHaveLength(10);
    expect(ids).not.toContain('s10');
  });

  it('get returns the bytes that were put, or undefined', async () => {
    const store = make();
    await store.put(scan('a', 1, bytesOf(7, 8, 9)));
    const got = await store.get('a');
    expect(Array.from(new Uint8Array(got!.bytes))).toEqual([7, 8, 9]);
    expect(await store.get('missing')).toBeUndefined();
  });

  it('VC-045: original round-trips as a copy, and list leaves it out', async () => {
    const store = make();
    const original = bytesOf(4, 5, 6);
    await store.put({ ...scan('a', 1, bytesOf(7, 8, 9)), original });
    new Uint8Array(original)[0] = 99;
    const got = (await store.get('a'))!;
    expect(Array.from(new Uint8Array(got.original!))).toEqual([4, 5, 6]);
    expect(Array.from(new Uint8Array(got.bytes))).toEqual([7, 8, 9]);
    new Uint8Array(got.original!)[0] = 42;
    expect(Array.from(new Uint8Array((await store.get('a'))!.original!))).toEqual([4, 5, 6]);
    expect(await store.list()).toEqual([{ id: 'a', name: 'name-a', savedAt: 1 }]);
  });

  it('VC-045: an entry put without original has no original key', async () => {
    const store = make();
    await store.put(scan('a', 1));
    expect(Object.keys((await store.get('a'))!).sort()).toEqual(['bytes', 'id', 'name', 'savedAt']);
  });

  it('VC-045: a put without original removes an earlier one', async () => {
    const store = make();
    await store.put({ ...scan('a', 1), original: bytesOf(4) });
    await store.put(scan('a', 2, bytesOf(4)));
    const got = (await store.get('a'))!;
    expect(got.original).toBeUndefined();
    expect('original' in got).toBe(false);
    expect(Array.from(new Uint8Array(got.bytes))).toEqual([4]);
  });

  it('remove deletes an entry and ignores unknown ids', async () => {
    const store = make();
    await store.put(scan('a', 1));
    await store.remove('a');
    await expect(store.remove('unknown')).resolves.toBeUndefined();
    expect(await store.list()).toEqual([]);
  });
}

describe('createMemoryScanStore', () => {
  contract(createMemoryScanStore);
});

/** An IDBFactory whose open request always fails asynchronously. */
function failingFactory(): IDBFactory {
  return {
    open: () => {
      const request = { error: new Error('blocked'), onerror: null } as unknown as IDBOpenDBRequest;
      setTimeout(() => request.onerror?.(new Event('error')));
      return request;
    },
  } as unknown as IDBFactory;
}

describe('openIndexedDbScanStore', () => {
  it('returns null without a factory', () => {
    expect(openIndexedDbScanStore(undefined)).toBeNull();
  });

  it('rejects every method when the database cannot be opened', async () => {
    const store = openIndexedDbScanStore(failingFactory())!;
    const calls = [store.list(), store.get('a'), store.put(scan('a', 1)), store.remove('a')];
    for (const call of calls) await expect(call).rejects.toThrow();
  });

  it('VC-045: still opens version 1 and only creates the scans store keyed by id', async () => {
    const opens: [string, number | undefined][] = [];
    const created: [string, IDBObjectStoreParameters | undefined][] = [];
    const factory = {
      open: (name: string, version?: number) => {
        opens.push([name, version]);
        const request = {
          error: new Error('stop after upgrade'),
          result: {
            createObjectStore: (store: string, options?: IDBObjectStoreParameters) => {
              created.push([store, options]);
            },
          },
          onupgradeneeded: null,
          onerror: null,
        } as unknown as IDBOpenDBRequest;
        setTimeout(() => {
          request.onupgradeneeded?.(new Event('upgradeneeded') as IDBVersionChangeEvent);
          request.onerror?.(new Event('error'));
        });
        return request;
      },
    } as unknown as IDBFactory;
    await expect(openIndexedDbScanStore(factory)!.list()).rejects.toThrow();
    expect(opens).toEqual([['vocal-coach', 1]]);
    expect(created).toEqual([['scans', { keyPath: 'id' }]]);
  });
});

describe('getBrowserScanStore', () => {
  it('is null where IndexedDB does not exist (jsdom)', () => {
    expect(getBrowserScanStore()).toBeNull();
    expect(getBrowserScanStore()).toBe(getBrowserScanStore());
  });
});

describe('hashFile', () => {
  it('returns the lowercase hex SHA-256 of the bytes', async () => {
    expect(await hashFile(new File(['abc'], 'abc.txt'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('returns undefined when crypto.subtle is missing or fails', async () => {
    vi.stubGlobal('crypto', {});
    expect(await hashFile(new File(['abc'], 'abc.txt'))).toBeUndefined();
    vi.stubGlobal('crypto', { subtle: { digest: () => Promise.reject(new Error('no')) } });
    expect(await hashFile(new File(['abc'], 'abc.txt'))).toBeUndefined();
  });
});
