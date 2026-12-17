// VC-044: "Edit details" in ScorePicker: the button next to "Edit lyrics", focus, and VC-041's
// save flow with the details status text. fetch is stubbed (no network); stores are in memory.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fixture from '../../score/fixtures/two-parts.musicxml?raw';
import { createMemoryScanStore, type ScanStore } from '../../score/scanStore.ts';
import type { Score } from '../../score/types.ts';
import { ScorePicker } from './ScorePicker.tsx';

/** SHA-256 of the three bytes "abc" (FIPS 180-2 test vector). */
const SHA_ABC = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
const NOTICE =
  'Scanned score: notes, rhythms and lyrics may be wrong. Check them against the original.';
const DETAILS_SAVED = 'Your part name and tempo changes are saved.';
const NOT_SAVED =
  'Your changes could not be saved in Recent scans. Use Download .mxl to keep them.';
const MXL = zipSync({ 'score.musicxml': strToU8(fixture) });

const scan = () =>
  fireEvent.change(screen.getByLabelText('Scan sheet music'), {
    target: { files: [new File(['abc'], 'page.png', { type: 'image/png' })] },
  });
const openScore = (content: string, name: string) =>
  fireEvent.change(screen.getByLabelText('Open score'), {
    target: { files: [new File([content], name)] },
  });
const heading = () => screen.findByRole('heading', { name: 'Two Parts' }, { timeout: 5000 });
const scanned = async () => {
  scan();
  await heading();
};
const flush = (ms = 30) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const detailsButton = () => screen.getByRole('button', { name: 'Edit details' });
const dialog = () => screen.getByRole('dialog', { name: 'Edit details: Two Parts' });
const field = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement;
const slot = () => document.querySelector('.score-picker__status') as HTMLElement;
const xmlOf = (bytes: ArrayBuffer | Uint8Array) =>
  strFromU8(unzipSync(new Uint8Array(bytes))['score.musicxml']);

const okFetch = () => {
  const fetchMock = vi.fn(() => Promise.resolve(new Response(MXL)));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

const editAndSave = (values: Record<string, string>) => {
  fireEvent.click(detailsButton());
  for (const [name, value] of Object.entries(values)) {
    fireEvent.change(field(name), { target: { value } });
  }
  fireEvent.click(screen.getByRole('button', { name: 'Save details' }));
};

function captureDownloads() {
  const blobs: Blob[] = [];
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    blobs.push(blob as Blob);
    return `blob:test-${blobs.length}`;
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  return blobs;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('VC-044: the Edit details button', () => {
  it('follows Edit lyrics in the Download row after a fresh scan', async () => {
    okFetch();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    await scanned();
    const download = screen.getByRole('button', { name: 'Download .mxl' });
    expect(detailsButton()).toHaveClass('btn', 'btn--secondary');
    expect(
      within(download.parentElement!)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Download .mxl', 'Edit lyrics', 'Edit details', 'Edit notes', 'Revert to scan']);
  });

  it('is there after a reused scan and after opening from Recent scans', async () => {
    okFetch();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    await scanned();
    scan();
    await screen.findByText(/Opened your saved scan/);
    expect(detailsButton()).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open page' }));
    await waitFor(() => expect(screen.queryByText(/Opened your saved scan/)).toBeNull());
    expect(detailsButton()).toBeInTheDocument();
  });

  it('is offered for a score opened with Open score', async () => {
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    openScore(fixture, 'two-parts.musicxml');
    await heading();
    expect(screen.getByRole('button', { name: 'Edit details' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Revert to scan' })).toBeNull();
  });

  it('opens the dialog, focuses the first name, and gives focus back to Edit details', async () => {
    okFetch();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    await scanned();
    fireEvent.click(detailsButton());
    expect(document.querySelector('.score-picker')!.lastElementChild).toContainElement(dialog());
    expect(document.activeElement).toBe(field('Name of part 1'));
    expect(screen.queryByRole('dialog', { name: /Edit lyrics/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close without saving' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(detailsButton());
  });

  it('Close without saving changes nothing', async () => {
    okFetch();
    const store = createMemoryScanStore();
    const onClear = vi.fn();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} onClear={onClear} />);
    await scanned();
    const before = await store.get(SHA_ABC);
    onClear.mockClear();
    fireEvent.click(detailsButton());
    fireEvent.change(field('Name of part 1'), { target: { value: 'Sopran' } });
    fireEvent.click(screen.getByRole('button', { name: 'Close without saving' }));
    await flush();
    expect(onClear).not.toHaveBeenCalled();
    expect(await store.get(SHA_ABC)).toEqual(before);
    expect(within(slot()).queryByRole('status')).toBeNull();
  });
});

describe('VC-044: saving', () => {
  it('renames the part card, keeps the selection, uses the new tempo and says it is saved', async () => {
    okFetch();
    const store = createMemoryScanStore();
    const onSelect = vi.fn();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} onSelect={onSelect} />);
    await scanned();
    const before = (await store.get(SHA_ABC))!;
    vi.spyOn(Date, 'now').mockReturnValue(before.savedAt + 60_000);
    fireEvent.click(screen.getByRole('radio', { name: /^Soprano/ }));
    onSelect.mockClear();

    editAndSave({ 'Name of part 1': 'Sopran', 'BPM from bar 0': '60' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(detailsButton());

    expect(await within(slot()).findByRole('status')).toHaveTextContent(DETAILS_SAVED);
    expect(screen.getByRole('radio', { name: /^Sopran: / })).toBeChecked();
    expect(screen.getByText('Selected part: Sopran')).toBeInTheDocument();
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    expect(onSelect).toHaveBeenCalledTimes(1);
    const [score, partId] = onSelect.mock.calls[0] as [Score, string];
    expect(partId).toBe('P1');
    expect(score.tempos).toEqual([{ startQuarter: 0, bpm: 60 }]);

    const after = (await store.get(SHA_ABC))!;
    expect(after).toMatchObject({ id: SHA_ABC, name: 'page', savedAt: before.savedAt + 60_000 });
    expect(xmlOf(after.bytes)).toContain('<part-name>Sopran</part-name>');
    expect(xmlOf(after.bytes)).toContain('<sound tempo="60"/>');

    // Reopening the dialog shows the saved values.
    fireEvent.click(detailsButton());
    expect(field('Name of part 1').value).toBe('Sopran');
    expect(field('BPM from bar 0').value).toBe('60');
  });

  it('the lyrics editor still says its own text', async () => {
    okFetch();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    await scanned();
    editAndSave({ 'Name of part 2': 'Tenore' });
    expect(await within(slot()).findByRole('status')).toHaveTextContent(DETAILS_SAVED);
    fireEvent.click(screen.getByRole('button', { name: 'Edit lyrics' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save lyrics' }));
    await waitFor(() =>
      expect(within(slot()).getByRole('status')).toHaveTextContent('Your lyric changes are saved.'),
    );
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit lyrics' }));
  });

  it('when put fails, the score still reloads and the slot shows the alert', async () => {
    okFetch();
    const inner = createMemoryScanStore();
    let fail = false;
    const store: ScanStore = {
      ...inner,
      put: (scan) => (fail ? Promise.reject(new Error('quota')) : inner.put(scan)),
    };
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    await scanned();
    fail = true;
    editAndSave({ 'Name of part 1': 'Sopran' });
    expect(await within(slot()).findByRole('alert')).toHaveTextContent(NOT_SAVED);
    expect(within(slot()).queryByRole('status')).toBeNull();
    expect(screen.getByRole('radio', { name: /^Sopran: / })).toBeInTheDocument();
  });

  it('Download .mxl after a save gives the new bytes', async () => {
    okFetch();
    const store = createMemoryScanStore();
    const blobs = captureDownloads();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    await scanned();
    editAndSave({ 'BPM from bar 0': '72' });
    await within(slot()).findByRole('status');
    fireEvent.click(screen.getByRole('button', { name: 'Download .mxl' }));
    const downloaded = new Uint8Array(await blobs[0].arrayBuffer());
    expect(Array.from(downloaded)).toEqual(
      Array.from(new Uint8Array((await store.get(SHA_ABC))!.bytes)),
    );
    expect(xmlOf(downloaded)).toContain('<per-minute>72</per-minute>');
  });
});
