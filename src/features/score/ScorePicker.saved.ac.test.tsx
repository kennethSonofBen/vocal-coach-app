// VC-020 acceptance criteria for ScorePicker beyond ScorePicker.saved.test.tsx: "Download .mxl"
// naming and visibility, saving after a scan, Recent scans order/open/remove, same-file reuse,
// Cancel across hashing, store lookup and fetch, silent storage failures, and VC-019 split parts
// on reopen. fetch is stubbed (no network); stores are in memory or hand-written fakes.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { strToU8, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fixture from '../../score/fixtures/two-parts.musicxml?raw';
import satb from '../../../e2e/fixtures/satb-two-staves.musicxml?raw';
import {
  createMemoryScanStore,
  type SavedScan,
  type SavedScanInfo,
  type ScanStore,
} from '../../score/scanStore.ts';
import { ScorePicker } from './ScorePicker.tsx';

const REUSED =
  'Opened your saved scan of this file. To scan it again, remove it from Recent scans.';
const NOTICE =
  'Scanned score: notes, rhythms and lyrics may be wrong. Check them against the original.';
/** SHA-256 of the three bytes "abc" (FIPS 180-2 test vector). */
const SHA_ABC = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
const SATB_PARTS = [
  'Soprano: 8 notes, C5–C5',
  'Alto: 7 notes, A4–A4',
  'Tenor: 8 notes, E3–E3',
  'Bass: 8 notes, C3–C3',
];

const mxlOf = (xml: string) => zipSync({ 'score.musicxml': strToU8(xml) });
// Built once: zip headers carry a timestamp, so two builds can differ.
const MXL = mxlOf(fixture);
const SATB_MXL = mxlOf(satb);
const mxl = () => MXL;
const bufferOf = (bytes: Uint8Array) => bytes.slice().buffer;
/** A source file whose bytes are "abc", so its id is SHA_ABC. */
const sourceFile = (name = 'page.png', content: string = 'abc') =>
  new File([content], name, { type: 'image/png' });
const scan = (file = sourceFile()) =>
  fireEvent.change(screen.getByLabelText('Scan sheet music'), { target: { files: [file] } });
const openScore = (content: string, name: string) =>
  fireEvent.change(screen.getByLabelText('Open score'), {
    target: { files: [new File([content], name)] },
  });
const flush = (ms = 30) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const heading = (name = 'Two Parts') => screen.findByRole('heading', { name }, { timeout: 5000 });
const recentRegion = () => screen.findByRole('region', { name: 'Recent scans' });
/** Entry names in the Recent scans list, top to bottom (from the "Open …" buttons). */
const listedNames = async () =>
  within(await recentRegion())
    .getAllByRole('button', { name: /^Open / })
    .map((b) => b.getAttribute('aria-label')!.replace(/^Open /, ''));
const partLabels = async () =>
  within(await screen.findByRole('group', { name: 'Parts' }, { timeout: 5000 }))
    .getAllByRole('radio')
    .map((r) => r.closest('label')?.textContent);

const okFetch = (body: BodyInit = mxl()) => {
  const fetchMock = vi.fn(() => Promise.resolve(new Response(body)));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

const seeded = async (...scans: SavedScan[]) => {
  const store = createMemoryScanStore();
  for (const s of scans) await store.put(s);
  return store;
};
const saved = (id: string, name: string, savedAt: number, bytes = mxl()): SavedScan => ({
  id,
  name,
  savedAt,
  bytes: bufferOf(bytes),
});

/** A store whose methods all reject. */
const failingStore = (): ScanStore => {
  const fail = () => Promise.reject(new Error('storage'));
  return { list: fail, get: fail, put: fail, remove: fail };
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** Captures what downloadFile saves: the blob, the anchor's download name, revoked URLs. */
function captureDownloads() {
  const blobs: Blob[] = [];
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    blobs.push(blob as Blob);
    return `blob:test-${blobs.length}`;
  });
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const names = () => click.mock.contexts.map((a) => (a as HTMLAnchorElement).download);
  const hrefs = () => click.mock.contexts.map((a) => (a as HTMLAnchorElement).href);
  return { blobs, revoke, click, names, hrefs };
}

const bytesOfBlob = async (blob: Blob) => Array.from(new Uint8Array(await blob.arrayBuffer()));
const arr = (bytes: Uint8Array | ArrayBuffer) => Array.from(new Uint8Array(bytes));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('VC-020 AC: scanStore prop', () => {
  it('defaults to the browser store, which is null in jsdom: no Recent scans, fetch is synchronous', () => {
    const fetchMock = vi.fn(() => new Promise<Response>(() => {}));
    vi.stubGlobal('fetch', fetchMock);
    render(<ScorePicker omrUrl="http://omr.test" />);
    scan();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Recent scans')).not.toBeInTheDocument();
  });

  it('scanStore={null}: scan loads, offers the download, no Recent scans', async () => {
    const fetchMock = okFetch();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={null} />);
    scan();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await heading();
    expect(screen.getByRole('button', { name: 'Download .mxl' })).toBeInTheDocument();
    await flush();
    expect(screen.queryByText('Recent scans')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('scanStore={null}: scanning the same file twice calls fetch twice (no reuse)', async () => {
    const fetchMock = okFetch();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={null} />);
    scan();
    await heading();
    scan();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('VC-020 AC: Download .mxl', () => {
  it('a zip result downloads as page.mxl with the scanned bytes, via an object URL that is revoked', async () => {
    okFetch(mxl());
    const dl = captureDownloads();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    scan();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Download .mxl' }, { timeout: 5000 }),
    );
    expect(dl.click).toHaveBeenCalledTimes(1);
    expect(dl.names()).toEqual(['page.mxl']);
    expect(dl.hrefs()).toEqual(['blob:test-1']);
    expect(await bytesOfBlob(dl.blobs[0])).toEqual(arr(mxl()));
    expect(dl.revoke).toHaveBeenCalledWith('blob:test-1');
    // The temporary link does not stay in the document.
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it('an uncompressed MusicXML result downloads as page.musicxml with those bytes', async () => {
    okFetch(fixture);
    const dl = captureDownloads();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={null} />);
    scan();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Download .mxl' }, { timeout: 5000 }),
    );
    expect(dl.names()).toEqual(['page.musicxml']);
    expect(await bytesOfBlob(dl.blobs[0])).toEqual(arr(strToU8(fixture)));
    expect(dl.revoke).toHaveBeenCalledWith('blob:test-1');
  });

  it('the name is the source stem: "Ave Verum.pdf" → "Ave Verum.mxl"', async () => {
    okFetch(mxl());
    const dl = captureDownloads();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={null} />);
    scan(new File(['%PDF'], 'Ave Verum.pdf', { type: 'application/pdf' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Download .mxl' }, { timeout: 5000 }),
    );
    expect(dl.names()).toEqual(['Ave Verum.mxl']);
  });

  it('can be clicked twice: each click downloads and revokes its own URL', async () => {
    okFetch(mxl());
    const dl = captureDownloads();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={null} />);
    scan();
    const button = await screen.findByRole('button', { name: 'Download .mxl' }, { timeout: 5000 });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(dl.names()).toEqual(['page.mxl', 'page.mxl']);
    expect(dl.revoke.mock.calls.map(([url]) => url)).toEqual(['blob:test-1', 'blob:test-2']);
  });

  it('nothing is downloaded until the button is clicked', async () => {
    okFetch(mxl());
    const dl = captureDownloads();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={null} />);
    scan();
    await screen.findByRole('button', { name: 'Download .mxl' }, { timeout: 5000 });
    expect(dl.click).not.toHaveBeenCalled();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it('disappears when a score is opened through "Open score"', async () => {
    okFetch(mxl());
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    scan();
    await screen.findByRole('button', { name: 'Download .mxl' }, { timeout: 5000 });
    openScore(satb, 'satb.musicxml');
    expect(await partLabels()).toEqual(SATB_PARTS);
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Download .mxl' })).not.toBeInTheDocument(),
    );
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });

  it('is not shown after a scan the service rejects', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(Response.json({ error: 'Down.' }, { status: 500 }))),
    );
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    scan();
    await screen.findByRole('alert');
    expect(screen.queryByRole('button', { name: 'Download .mxl' })).not.toBeInTheDocument();
  });

  it('is not shown after a scan whose result the loader rejects', async () => {
    okFetch('this is not a score');
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    scan();
    await screen.findByRole('alert');
    expect(screen.queryByRole('button', { name: 'Download .mxl' })).not.toBeInTheDocument();
  });

  it('is not shown for a score opened through "Open score"', async () => {
    render(<ScorePicker scanStore={createMemoryScanStore()} />);
    openScore(fixture, 'two-parts.musicxml');
    await heading();
    expect(screen.queryByRole('button', { name: 'Download .mxl' })).not.toBeInTheDocument();
  });
});

describe('VC-020 AC: a successful scan is saved', () => {
  it('lists "page" with <time dateTime> of the save time, under id = SHA-256 of the source', async () => {
    okFetch(mxl());
    const now = Date.UTC(2026, 4, 17, 9, 30, 0);
    vi.spyOn(Date, 'now').mockReturnValue(now);
    const store = createMemoryScanStore();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    scan(sourceFile('page.png', 'abc'));
    const region = await recentRegion();
    const item = within(region).getByText('page').closest('li')!;
    const time = item.querySelector('time');
    expect(time).not.toBeNull();
    expect(time!.getAttribute('dateTime')).toBe('2026-05-17T09:30:00.000Z');
    expect(await store.list()).toEqual([{ id: SHA_ABC, name: 'page', savedAt: now }]);
    expect(new Uint8Array((await store.get(SHA_ABC))!.bytes)).toEqual(mxl());
  });

  it('the entry name is the source stem ("Ave Verum.pdf" → "Ave Verum")', async () => {
    okFetch(mxl());
    const store = createMemoryScanStore();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    scan(new File(['%PDF'], 'Ave Verum.pdf'));
    expect(await screen.findByRole('button', { name: 'Open Ave Verum' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove Ave Verum' })).toBeInTheDocument();
    expect((await store.list())[0].name).toBe('Ave Verum');
  });

  it('a scan whose result the loader rejects is not saved', async () => {
    okFetch('this is not a score');
    const store = createMemoryScanStore();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    scan();
    await screen.findByRole('alert');
    await flush();
    expect(await store.list()).toEqual([]);
    expect(screen.queryByText('Recent scans')).not.toBeInTheDocument();
  });

  it('a scan the service rejects is not saved', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(Response.json({ error: 'Down.' }, { status: 500 }))),
    );
    const store = createMemoryScanStore();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    scan();
    await screen.findByRole('alert');
    await flush();
    expect(await store.list()).toEqual([]);
  });

  it('a new scan into a full store (10) keeps 10 entries and drops the oldest', async () => {
    okFetch(mxl());
    const entries = Array.from({ length: 10 }, (_, i) => saved(`id${i}`, `old${i}`, 1000 + i));
    const store = await seeded(...entries);
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    await screen.findByRole('button', { name: 'Open old9' });
    scan();
    await screen.findByRole('button', { name: 'Open page' }, { timeout: 5000 });
    const names = await listedNames();
    expect(names).toHaveLength(10);
    expect(names[0]).toBe('page');
    expect(names).not.toContain('old0');
  });

  it('without crypto.subtle the scan is still saved (random id) and the same file is sent again', async () => {
    vi.stubGlobal('crypto', {});
    const fetchMock = okFetch();
    const store = createMemoryScanStore();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    scan();
    await screen.findByRole('button', { name: 'Open page' }, { timeout: 5000 });
    const [first] = await store.list();
    expect(first.id).not.toBe(SHA_ABC);
    expect(first.id.length).toBeGreaterThan(0);
    scan();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(REUSED)).not.toBeInTheDocument();
  });
});

describe('VC-020 AC: Recent scans list', () => {
  it('shows on mount, newest first, with Open <name> and Remove <name> buttons, even without omrUrl', async () => {
    const store = await seeded(
      saved('a', 'Older', Date.UTC(2026, 0, 1)),
      saved('b', 'Newest', Date.UTC(2026, 2, 1)),
      saved('c', 'Middle', Date.UTC(2026, 1, 1)),
    );
    render(<ScorePicker scanStore={store} />);
    expect(await listedNames()).toEqual(['Newest', 'Middle', 'Older']);
    const region = await recentRegion();
    for (const name of ['Newest', 'Middle', 'Older']) {
      expect(within(region).getByRole('button', { name: `Open ${name}` })).toBeEnabled();
      expect(within(region).getByRole('button', { name: `Remove ${name}` })).toBeEnabled();
    }
    expect(
      Array.from(region.querySelectorAll('time')).map((t) => t.getAttribute('dateTime')),
    ).toEqual(['2026-03-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z']);
  });

  it('is hidden when the store is empty', async () => {
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    await flush();
    expect(screen.queryByText('Recent scans')).not.toBeInTheDocument();
  });

  it('a new scan appears at the top', async () => {
    okFetch(mxl());
    const store = await seeded(saved('x', 'Earlier', 1));
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    await screen.findByRole('button', { name: 'Open Earlier' });
    scan();
    await screen.findByRole('button', { name: 'Open page' }, { timeout: 5000 });
    expect(await listedNames()).toEqual(['page', 'Earlier']);
  });
});

describe('VC-020 AC: Open a saved scan', () => {
  it('with no omrUrl and zero fetch calls: loads, shows the scanned notice and Download .mxl', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const store = await seeded(saved('x', 'Ave', 1));
    const onSelect = vi.fn();
    const onClear = vi.fn();
    render(<ScorePicker scanStore={store} onSelect={onSelect} onClear={onClear} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Ave' }));
    await heading();
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download .mxl' })).toBeInTheDocument();
    expect(screen.queryByText(REUSED)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(await partLabels()).toHaveLength(2);
    await flush();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Download after Open saves the stored bytes as <name>.mxl', async () => {
    const store = await seeded(saved('x', 'Ave', 1));
    const dl = captureDownloads();
    render(<ScorePicker scanStore={store} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Ave' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Download .mxl' }, { timeout: 5000 }),
    );
    expect(dl.names()).toEqual(['Ave.mxl']);
    expect(await bytesOfBlob(dl.blobs[0])).toEqual(arr(mxl()));
    expect(dl.revoke).toHaveBeenCalled();
  });

  it('Download after opening a saved uncompressed MusicXML entry is named <name>.musicxml', async () => {
    const store = await seeded(saved('x', 'Plain', 1, strToU8(fixture)));
    const dl = captureDownloads();
    render(<ScorePicker scanStore={store} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Plain' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Download .mxl' }, { timeout: 5000 }),
    );
    expect(dl.names()).toEqual(['Plain.musicxml']);
  });

  it('touches savedAt to now, so the opened entry moves to the top', async () => {
    const store = await seeded(saved('old', 'Old', 1000), saved('new', 'New', 2000));
    render(<ScorePicker scanStore={store} />);
    expect(await listedNames()).toEqual(['New', 'Old']);
    const before = Date.now();
    fireEvent.click(screen.getByRole('button', { name: 'Open Old' }));
    await heading();
    await waitFor(async () => expect(await listedNames()).toEqual(['Old', 'New']));
    const old = (await store.list()).find((i) => i.id === 'old')!;
    expect(old.savedAt).toBeGreaterThanOrEqual(before);
    // The touch keeps the bytes and the name.
    expect(new Uint8Array((await store.get('old'))!.bytes)).toEqual(mxl());
    expect(old.name).toBe('Old');
  });

  it('a touched entry is not the one dropped by the cap', async () => {
    okFetch(mxl());
    const entries = Array.from({ length: 10 }, (_, i) => saved(`id${i}`, `e${i}`, 1000 + i));
    const store = await seeded(...entries);
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open e0' }));
    await heading();
    await waitFor(async () => expect((await listedNames())[0]).toBe('e0'));
    scan();
    await screen.findByRole('button', { name: 'Open page' }, { timeout: 5000 });
    const names = await listedNames();
    expect(names).toHaveLength(10);
    expect(names).toContain('e0');
    expect(names).not.toContain('e1');
  });

  it('VC-019: reopening a saved SATB scan shows the split Soprano/Alto/Tenor/Bass parts', async () => {
    const store = await seeded(saved('s', 'satb', 1, SATB_MXL));
    const onSelect = vi.fn();
    render(<ScorePicker scanStore={store} onSelect={onSelect} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open satb' }));
    expect(await partLabels()).toEqual(SATB_PARTS);
    fireEvent.click(screen.getByRole('radio', { name: /^Alto/ }));
    expect(onSelect.mock.lastCall![1]).toBe('P1~2');
  });

  it('VC-019: a scanned SATB score reopens with the same split parts as when scanned', async () => {
    okFetch(SATB_MXL);
    const store = createMemoryScanStore();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    scan();
    expect(await partLabels()).toEqual(SATB_PARTS);
    // Stored bytes are the scan result as received, not a re-serialised split score.
    expect(new Uint8Array((await store.get(SHA_ABC))!.bytes)).toEqual(SATB_MXL);
    openScore(fixture, 'two-parts.musicxml');
    await heading();
    fireEvent.click(await screen.findByRole('button', { name: 'Open page' }));
    await waitFor(async () => expect(await partLabels()).toEqual(SATB_PARTS));
  });

  it('an entry that vanished from the store loads nothing and leaves the list', async () => {
    const store = await seeded(saved('x', 'Gone', 1));
    render(<ScorePicker scanStore={store} />);
    const button = await screen.findByRole('button', { name: 'Open Gone' });
    await store.remove('x');
    fireEvent.click(button);
    await waitFor(() => expect(screen.queryByText('Recent scans')).not.toBeInTheDocument());
    expect(screen.queryByRole('heading', { name: 'Two Parts' })).not.toBeInTheDocument();
  });

  it('a newer "Open score" wins over a slower Open of a saved entry', async () => {
    const store = await seeded(saved('x', 'Ave', 1, SATB_MXL));
    const slow = deferred<SavedScan | undefined>();
    const slowStore: ScanStore = { ...store, get: () => slow.promise };
    render(<ScorePicker scanStore={slowStore} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Ave' }));
    openScore(fixture, 'two-parts.musicxml');
    await heading();
    slow.resolve(await store.get('x'));
    await flush(100);
    expect(screen.getByRole('heading', { name: 'Two Parts' })).toBeInTheDocument();
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });
});

describe('VC-020 AC: Remove a saved scan', () => {
  it('removes the entry from the store and the list; the other entries stay', async () => {
    const store = await seeded(saved('a', 'One', 1), saved('b', 'Two', 2));
    render(<ScorePicker scanStore={store} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove One' }));
    await waitFor(async () => expect(await listedNames()).toEqual(['Two']));
    expect(await store.get('a')).toBeUndefined();
    expect((await store.list()).map((i) => i.id)).toEqual(['b']);
  });

  it('removing the last entry hides the section and keeps the loaded score', async () => {
    const store = await seeded(saved('a', 'Only', 1));
    render(<ScorePicker scanStore={store} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Only' }));
    await heading();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Only' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Recent scans' })).not.toBeInTheDocument(),
    );
    expect(await store.list()).toEqual([]);
    expect(screen.getByRole('heading', { name: 'Two Parts' })).toBeInTheDocument();
    expect(await partLabels()).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Download .mxl' })).toBeInTheDocument();
  });

  it('after Remove, scanning the same file goes to the service again', async () => {
    const fetchMock = okFetch(mxl());
    const store = await seeded(saved(SHA_ABC, 'page', 1));
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove page' }));
    await waitFor(async () => expect(await store.list()).toEqual([]));
    scan();
    await heading();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(REUSED)).not.toBeInTheDocument();
  });

  it('a remove that fails does not break the picker', async () => {
    const store = await seeded(saved('a', 'Stuck', 1));
    const stuck: ScanStore = { ...store, remove: () => Promise.reject(new Error('nope')) };
    render(<ScorePicker scanStore={stuck} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Stuck' }));
    await flush();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('VC-020 AC: same-file reuse', () => {
  it('a file whose entry exists makes no fetch call, loads the saved score and shows the reuse message', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const store = await seeded(saved(SHA_ABC, 'page', 1));
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    await screen.findByRole('button', { name: 'Open page' });
    scan(sourceFile('renamed-copy.png', 'abc'));
    expect(await screen.findByText(REUSED, {}, { timeout: 5000 })).toBeInTheDocument();
    await heading();
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download .mxl' })).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await flush();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reuse touches the entry, moving it to the top', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const store = await seeded(saved(SHA_ABC, 'page', 1), saved('other', 'Other', 2));
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    expect(await listedNames()).toEqual(['Other', 'page']);
    scan();
    await screen.findByText(REUSED, {}, { timeout: 5000 });
    await waitFor(async () => expect(await listedNames()).toEqual(['page', 'Other']));
  });

  it('a file with different bytes is sent to the service and saved as a new entry', async () => {
    const fetchMock = okFetch(mxl());
    const store = await seeded(saved(SHA_ABC, 'page', 1));
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    await screen.findByRole('button', { name: 'Open page' });
    scan(sourceFile('page.png', 'abd'));
    await heading();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(REUSED)).not.toBeInTheDocument();
    await waitFor(async () => expect(await store.list()).toHaveLength(2));
  });

  it('the reuse message goes away when the next scan goes to the service', async () => {
    const fetchMock = okFetch(mxl());
    const store = await seeded(saved(SHA_ABC, 'page', 1));
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    await screen.findByRole('button', { name: 'Open page' });
    scan();
    await screen.findByText(REUSED, {}, { timeout: 5000 });
    scan(sourceFile('other.png', 'xyz'));
    await screen.findByRole('button', { name: 'Open other' }, { timeout: 5000 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(REUSED)).not.toBeInTheDocument();
  });

  it('VC-019: a reused SATB scan shows the split parts', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const store = await seeded(saved(SHA_ABC, 'page', 1, SATB_MXL));
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    await screen.findByRole('button', { name: 'Open page' });
    scan();
    await screen.findByText(REUSED, {}, { timeout: 5000 });
    expect(await partLabels()).toEqual(SATB_PARTS);
  });
});

describe('VC-020 AC: while a scan runs', () => {
  it('Open and Remove are disabled, and enabled again after Cancel', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {})),
    );
    const store = await seeded(saved('x', 'Ave', 1));
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    await screen.findByRole('button', { name: 'Open Ave' });
    scan(sourceFile('new.png', 'new bytes'));
    await screen.findByRole('status');
    expect(screen.getByRole('button', { name: 'Open Ave' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Remove Ave' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Open Ave' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Remove Ave' })).toBeEnabled();
  });

  it('Open and Remove are disabled while the file is being hashed', async () => {
    const digest = deferred<ArrayBuffer>();
    vi.stubGlobal('crypto', { subtle: { digest: () => digest.promise } });
    vi.stubGlobal('fetch', vi.fn());
    const store = await seeded(saved('x', 'Ave', 1));
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    await screen.findByRole('button', { name: 'Open Ave' });
    scan();
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open Ave' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Remove Ave' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  });
});

describe('VC-020 AC: Cancel during hash, lookup and request', () => {
  it('Cancel while hashing: the hash result is ignored (no lookup, no fetch, nothing loaded)', async () => {
    const digest = deferred<ArrayBuffer>();
    vi.stubGlobal('crypto', { subtle: { digest: () => digest.promise } });
    const fetchMock = okFetch(mxl());
    const store = await seeded(saved('x', 'Ave', 1));
    const get = vi.spyOn(store, 'get');
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    await screen.findByRole('button', { name: 'Open Ave' });
    scan();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    digest.resolve(new Uint8Array(32).buffer);
    await flush(100);
    expect(get).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { name: 'Two Parts' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(await listedNames()).toEqual(['Ave']);
  });

  it('Cancel during the store lookup: a hit that arrives afterwards is ignored', async () => {
    const fetchMock = okFetch(mxl());
    const store = await seeded(saved(SHA_ABC, 'page', 1));
    const lookup = deferred<SavedScan | undefined>();
    const slow: ScanStore = { ...store, get: () => lookup.promise };
    render(<ScorePicker omrUrl="http://omr.test" scanStore={slow} />);
    await screen.findByRole('button', { name: 'Open page' });
    scan();
    // Wait until the hash is done and the lookup is pending.
    await flush();
    expect(screen.getByRole('status')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    lookup.resolve(await store.get(SHA_ABC));
    await flush(100);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { name: 'Two Parts' })).not.toBeInTheDocument();
    expect(screen.queryByText(REUSED)).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    // Not touched either.
    expect((await store.list())[0].savedAt).toBe(1);
  });

  it('Cancel during the store lookup: a miss that arrives afterwards sends no request', async () => {
    const fetchMock = okFetch(mxl());
    const store = createMemoryScanStore();
    const lookup = deferred<SavedScan | undefined>();
    const slow: ScanStore = { ...store, get: () => lookup.promise };
    render(<ScorePicker omrUrl="http://omr.test" scanStore={slow} />);
    scan();
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    lookup.resolve(undefined);
    await flush(100);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(await store.list()).toEqual([]);
  });

  it('Cancel during the request: a response that arrives afterwards is not loaded or saved', async () => {
    const response = deferred<Response>();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => response.promise),
    );
    const store = createMemoryScanStore();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    scan();
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    response.resolve(new Response(mxl()));
    await flush(100);
    expect(screen.queryByRole('heading', { name: 'Two Parts' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Download .mxl' })).not.toBeInTheDocument();
    expect(await store.list()).toEqual([]);
    expect(screen.queryByText('Recent scans')).not.toBeInTheDocument();
  });

  it('after Cancel during the lookup, a new scan of the same file is reused normally', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const store = await seeded(saved(SHA_ABC, 'page', 1));
    const lookups: ReturnType<typeof deferred<SavedScan | undefined>>[] = [];
    const slow: ScanStore = {
      ...store,
      get: () => {
        const d = deferred<SavedScan | undefined>();
        lookups.push(d);
        return d.promise;
      },
    };
    render(<ScorePicker omrUrl="http://omr.test" scanStore={slow} />);
    await screen.findByRole('button', { name: 'Open page' });
    scan();
    await waitFor(() => expect(lookups).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    scan();
    await waitFor(() => expect(lookups).toHaveLength(2));
    const hit = await store.get(SHA_ABC);
    lookups[1].resolve(hit);
    lookups[0].resolve(hit);
    expect(await screen.findByText(REUSED, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('after Cancel during the lookup, "Open score" shows its file and the late hit is ignored', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const store = await seeded(saved(SHA_ABC, 'page', 1, SATB_MXL));
    const lookup = deferred<SavedScan | undefined>();
    const slow: ScanStore = { ...store, get: () => lookup.promise };
    render(<ScorePicker omrUrl="http://omr.test" scanStore={slow} />);
    await screen.findByRole('button', { name: 'Open page' });
    scan();
    await flush();
    // The scan input is disabled while scanning, but "Open score" is too; the lookup still runs.
    expect(screen.getByLabelText('Open score')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    openScore(fixture, 'two-parts.musicxml');
    await heading();
    lookup.resolve(await store.get(SHA_ABC));
    await flush(100);
    expect(screen.getByRole('heading', { name: 'Two Parts' })).toBeInTheDocument();
    expect(screen.queryByText(REUSED)).not.toBeInTheDocument();
  });
});

describe('VC-020 AC: storage failures are silent', () => {
  it('a store whose methods all reject: score loads, Download offered, no alert, no Recent scans, one fetch', async () => {
    const fetchMock = okFetch(mxl());
    render(<ScorePicker omrUrl="http://omr.test" scanStore={failingStore()} />);
    scan();
    await heading();
    expect(screen.getByRole('button', { name: 'Download .mxl' })).toBeInTheDocument();
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    await flush(50);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('Recent scans')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a failing store: the download still works', async () => {
    okFetch(mxl());
    const dl = captureDownloads();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={failingStore()} />);
    scan();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Download .mxl' }, { timeout: 5000 }),
    );
    expect(dl.names()).toEqual(['page.mxl']);
    expect(await bytesOfBlob(dl.blobs[0])).toEqual(arr(mxl()));
  });

  it('a failing store: a service error still shows its alert once, with no storage message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(Response.json({ error: 'Down.' }, { status: 500 }))),
    );
    render(<ScorePicker omrUrl="http://omr.test" scanStore={failingStore()} />);
    scan();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).not.toMatch(/storage/i);
  });

  it('only put rejects: the scan loads and nothing is listed', async () => {
    const fetchMock = okFetch(mxl());
    const store = createMemoryScanStore();
    const noPut: ScanStore = { ...store, put: () => Promise.reject(new Error('quota')) };
    render(<ScorePicker omrUrl="http://omr.test" scanStore={noPut} />);
    scan();
    await heading();
    await flush(50);
    expect(screen.getByRole('button', { name: 'Download .mxl' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('Recent scans')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('only get rejects: the scan goes to the service and is saved', async () => {
    const fetchMock = okFetch(mxl());
    const store = createMemoryScanStore();
    const noGet: ScanStore = { ...store, get: () => Promise.reject(new Error('read')) };
    render(<ScorePicker omrUrl="http://omr.test" scanStore={noGet} />);
    scan();
    await heading();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: 'Open page' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('only list rejects: the section stays hidden and scanning works', async () => {
    const fetchMock = okFetch(mxl());
    const store = createMemoryScanStore();
    const noList: ScanStore = {
      ...store,
      list: () => Promise.reject<SavedScanInfo[]>(new Error('list')),
    };
    render(<ScorePicker omrUrl="http://omr.test" scanStore={noList} />);
    scan();
    await heading();
    await flush(50);
    expect(screen.queryByText('Recent scans')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('Open of a saved entry whose get rejects shows no alert', async () => {
    const store = await seeded(saved('x', 'Ave', 1));
    const noGet: ScanStore = { ...store, get: () => Promise.reject(new Error('read')) };
    render(<ScorePicker scanStore={noGet} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Ave' }));
    await flush(50);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
