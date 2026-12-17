// VC-041: "Edit lyrics" in ScorePicker: the button, the dialog's focus, and the save flow
// (save before show into the scan's Recent scans entry, the part and voice kept, the status slot,
// Download after a save). fetch is stubbed (no network); stores are in memory or fakes.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fixture from '../../score/fixtures/two-parts.musicxml?raw';
import { createMemoryScanStore, type SavedScan, type ScanStore } from '../../score/scanStore.ts';
import type { Score } from '../../score/types.ts';
import { ScorePicker } from './ScorePicker.tsx';

/** SHA-256 of the three bytes "abc" (FIPS 180-2 test vector). */
const SHA_ABC = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
const NOTICE =
  'Scanned score: notes, rhythms and lyrics may be wrong. Check them against the original.';
const SAVED = 'Your lyric changes are saved.';
const NOT_SAVED =
  'Your changes could not be saved in Recent scans. Use Download .mxl to keep them.';
const MXL = zipSync({ 'score.musicxml': strToU8(fixture) });

const sourceFile = () => new File(['abc'], 'page.png', { type: 'image/png' });
const scan = () =>
  fireEvent.change(screen.getByLabelText('Scan sheet music'), {
    target: { files: [sourceFile()] },
  });
const openScore = (content: string, name: string) =>
  fireEvent.change(screen.getByLabelText('Open score'), {
    target: { files: [new File([content], name)] },
  });
const heading = () => screen.findByRole('heading', { name: 'Two Parts' }, { timeout: 5000 });
const flush = (ms = 30) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const editButton = () => screen.getByRole('button', { name: 'Edit lyrics' });
const dialog = () => screen.getByRole('dialog', { name: 'Edit lyrics: Two Parts' });
const field = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement;
const slot = () => document.querySelector('.score-picker__status') as HTMLElement;

const okFetch = () => {
  const fetchMock = vi.fn(() => Promise.resolve(new Response(MXL)));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

/** Scans page.png, then opens the editor and saves `value` in the field `name`. */
const scanned = async () => {
  scan();
  await heading();
};
const editAndSave = (name: string, value: string) => {
  fireEvent.click(editButton());
  fireEvent.change(field(name), { target: { value } });
  fireEvent.click(screen.getByRole('button', { name: 'Save lyrics' }));
};

/** Text of the score entry in saved zip bytes. */
const xmlOf = (bytes: ArrayBuffer | Uint8Array) =>
  strFromU8(unzipSync(new Uint8Array(bytes))['score.musicxml']);

const lyricsOn = (score: Score, partId: string, midi: number) =>
  score.parts.find((p) => p.id === partId)!.notes.find((n) => n.midi === midi && !n.chord)?.lyrics;

/** A memory store whose `put` waits forever, or rejects. */
const storeWith = (put: ScanStore['put']) => {
  const inner = createMemoryScanStore();
  const store: ScanStore = { ...inner, put };
  return { store, inner };
};

function captureDownloads() {
  const blobs: Blob[] = [];
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    blobs.push(blob as Blob);
    return `blob:test-${blobs.length}`;
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const names = () => click.mock.contexts.map((a) => (a as HTMLAnchorElement).download);
  return { blobs, names };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('VC-041: the Edit lyrics button', () => {
  it('sits next to Download .mxl, in the same row, after a fresh scan', async () => {
    okFetch();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    await scanned();
    expect(editButton()).toHaveClass('btn', 'btn--secondary');
    expect(editButton().parentElement).toBe(
      screen.getByRole('button', { name: 'Download .mxl' }).parentElement,
    );
  });

  it('is there after a reused scan and after opening from Recent scans', async () => {
    const fetchMock = okFetch();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    await scanned();
    scan();
    await screen.findByText(/Opened your saved scan/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(editButton()).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open page' }));
    await waitFor(() => expect(screen.queryByText(/Opened your saved scan/)).toBeNull());
    expect(editButton()).toBeInTheDocument();
  });

  it('is there without a store too', async () => {
    okFetch();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={null} />);
    await scanned();
    expect(editButton()).toBeInTheDocument();
  });

  it('is offered for a score opened with Open score', async () => {
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    openScore(fixture, 'two-parts.musicxml');
    await heading();
    expect(screen.getByRole('button', { name: 'Edit lyrics' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Revert to scan' })).not.toBeInTheDocument();
  });
});

describe('VC-041: the dialog in the picker', () => {
  it('opens as the picker’s last child, focuses the first field, and gives focus back on close', async () => {
    okFetch();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    await scanned();
    fireEvent.click(editButton());
    const picker = document.querySelector('.score-picker')!;
    expect(picker.lastElementChild).toContainElement(dialog());
    expect(document.activeElement).toBe(field('Bar 0, note 1, G4'));
    fireEvent.click(screen.getByRole('button', { name: 'Close without saving' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(editButton());
  });

  it('Close without saving changes nothing', async () => {
    okFetch();
    const store = createMemoryScanStore();
    const onClear = vi.fn();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} onClear={onClear} />);
    await scanned();
    const before = await store.get(SHA_ABC);
    onClear.mockClear();
    fireEvent.click(editButton());
    fireEvent.change(field('Bar 1, note 3, G5'), { target: { value: 'jah' } });
    fireEvent.click(screen.getByRole('button', { name: 'Close without saving' }));
    await flush();
    expect(onClear).not.toHaveBeenCalled();
    expect(await store.get(SHA_ABC)).toEqual(before);
    expect(within(slot()).queryByRole('status')).toBeNull();
  });
});

describe('VC-041: saving', () => {
  it('reloads the score with the edit, keeps part and notice, and says it is saved', async () => {
    okFetch();
    const onSelect = vi.fn();
    const onClear = vi.fn();
    render(
      <ScorePicker
        omrUrl="http://omr.test"
        scanStore={createMemoryScanStore()}
        onSelect={onSelect}
        onClear={onClear}
      />,
    );
    await scanned();
    fireEvent.click(screen.getByRole('radio', { name: /^Soprano/ }));
    onClear.mockClear();
    onSelect.mockClear();

    editAndSave('Bar 1, note 1, C5', 'le');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(editButton());

    expect(await within(slot()).findByRole('status')).toHaveTextContent(SAVED);
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledTimes(1);
    const [score, partId, voice] = onSelect.mock.calls[0] as [Score, string, string?];
    expect(partId).toBe('P1');
    expect(voice).toBeUndefined();
    expect(lyricsOn(score, 'P1', 72)).toEqual([{ verse: '1', text: 'le', syllabic: 'end' }]);
    expect(lyricsOn(score, 'P1', 76)).toEqual([{ verse: '1', text: 'lu', syllabic: 'single' }]);
    expect(screen.getByRole('radio', { name: /^Soprano/ })).toBeChecked();
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
  });

  it('keeps a picked voice', async () => {
    okFetch();
    const onSelect = vi.fn();
    render(
      <ScorePicker
        omrUrl="http://omr.test"
        scanStore={createMemoryScanStore()}
        onSelect={onSelect}
      />,
    );
    await scanned();
    fireEvent.click(screen.getByRole('radio', { name: /^Tenor/ }));
    const voices = screen.getByRole('group', { name: 'Voices' });
    const voice2 = within(voices).getAllByRole('radio')[2];
    fireEvent.click(voice2);
    onSelect.mockClear();
    // VC-052: the editor opens on the practised line, Tenor voice 2, whose one field is A4.
    editAndSave('Bar 1, note 1, A4', 'ah');
    await within(slot()).findByRole('status');
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0].slice(1)).toEqual(['P2', '2']);
    expect(
      within(screen.getByRole('group', { name: 'Voices' })).getAllByRole('radio')[2],
    ).toBeChecked();
  });

  it('VC-052: opens the editor on the practised part and voice, and again after a save', async () => {
    okFetch();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    await scanned();
    fireEvent.click(screen.getByRole('radio', { name: /^Tenor/ }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Voices' })).getAllByRole('radio')[2]);
    fireEvent.click(editButton());
    expect(within(dialog()).getByRole('combobox', { name: 'Part' })).toHaveDisplayValue('Tenor');
    expect(within(dialog()).getByRole('combobox', { name: 'Voice' })).toHaveDisplayValue('2');
    expect(
      within(dialog())
        .getAllByRole('textbox')
        .map((f) => f.getAttribute('aria-label')),
    ).toEqual(['Bar 1, note 1, A4']);
    fireEvent.change(field('Bar 1, note 1, A4'), { target: { value: 'ah' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save lyrics' }));
    await within(slot()).findByRole('status');
    fireEvent.click(editButton());
    expect(within(dialog()).getByRole('combobox', { name: 'Part' })).toHaveDisplayValue('Tenor');
    expect(within(dialog()).getByRole('combobox', { name: 'Voice' })).toHaveDisplayValue('2');
    expect(field('Bar 1, note 1, A4').value).toBe('ah');
  });

  it('replaces the Recent scans entry (same id and name, new savedAt, new bytes) and reopens edited', async () => {
    const fetchMock = okFetch();
    const store = createMemoryScanStore();
    await store.put({
      id: 'older',
      name: 'older',
      savedAt: Date.now() + 60_000,
      bytes: MXL.slice().buffer,
    });
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    await scanned();
    // The future-dated entry stays on top after the scan.
    const before = (await store.get(SHA_ABC))!;
    vi.spyOn(Date, 'now').mockReturnValue(before.savedAt + 120_000);
    editAndSave('Bar 1, note 3, G5', 'jah');
    await within(slot()).findByRole('status');
    const after = (await store.get(SHA_ABC)) as SavedScan;
    expect(after).toMatchObject({ id: SHA_ABC, name: 'page', savedAt: before.savedAt + 120_000 });
    expect(xmlOf(after.bytes)).toContain('<text>jah</text>');
    expect(xmlOf(after.bytes).startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect((await store.list()).map((i) => i.id)).toEqual([SHA_ABC, 'older']);
    expect(
      within(screen.getByRole('region', { name: 'Recent scans' }))
        .getAllByRole('button', { name: /^Open / })
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Open page', 'Open older']);

    // Scanning the same source again reuses the edited scan.
    scan();
    await screen.findByText(/Opened your saved scan/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(editButton());
    expect(field('Bar 1, note 3, G5').value).toBe('jah');
  });

  it('Download .mxl saves the corrected bytes under the same name', async () => {
    okFetch();
    const store = createMemoryScanStore();
    const downloads = captureDownloads();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    await scanned();
    editAndSave('Bar 1, note 3, G5', 'jah');
    await within(slot()).findByRole('status');
    fireEvent.click(screen.getByRole('button', { name: 'Download .mxl' }));
    expect(downloads.names()).toEqual(['page.mxl']);
    const downloaded = new Uint8Array(await downloads.blobs[0].arrayBuffer());
    expect(Array.from(downloaded)).toEqual(
      Array.from(new Uint8Array((await store.get(SHA_ABC))!.bytes)),
    );
    expect(xmlOf(downloaded)).toContain('<text>jah</text>');
  });

  it('a second edit starts from the saved one', async () => {
    okFetch();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    await scanned();
    editAndSave('Bar 1, note 3, G5', 'jah');
    await within(slot()).findByRole('status');
    fireEvent.click(editButton());
    expect(field('Bar 1, note 3, G5').value).toBe('jah');
  });

  it.each([
    ['put fails', () => storeWith(() => Promise.reject(new Error('quota'))).store],
    [
      'list fails after put',
      () => ({ ...createMemoryScanStore(), list: () => Promise.reject(new Error('x')) }),
    ],
  ])('when %s, the score still reloads and the slot shows the alert', async (_, makeStore) => {
    okFetch();
    const onSelect = vi.fn();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={makeStore()} onSelect={onSelect} />);
    await scanned();
    fireEvent.click(screen.getByRole('radio', { name: /^Soprano/ }));
    onSelect.mockClear();
    editAndSave('Bar 1, note 3, G5', 'jah');
    expect(await within(slot()).findByRole('alert')).toHaveTextContent(NOT_SAVED);
    expect(within(slot()).queryByRole('status')).toBeNull();
    const score = onSelect.mock.calls[0][0] as Score;
    expect(lyricsOn(score, 'P1', 79)).toEqual([{ verse: '1', text: 'jah', syllabic: 'single' }]);
  });

  it('without a store, the score reloads and the slot shows the alert', async () => {
    okFetch();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={null} />);
    await scanned();
    editAndSave('Bar 1, note 3, G5', 'jah');
    expect(await within(slot()).findByRole('alert')).toHaveTextContent(NOT_SAVED);
    fireEvent.click(editButton());
    expect(field('Bar 1, note 3, G5').value).toBe('jah');
  });

  it('when put takes longer than 500 ms, the score is shown with the alert after the wait', async () => {
    okFetch();
    const { store } = storeWith(() => new Promise<void>(() => {}));
    const onSelect = vi.fn();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} onSelect={onSelect} />);
    // The scan itself also waits 500 ms for the held put.
    scan();
    await heading();
    fireEvent.click(screen.getByRole('radio', { name: /^Soprano/ }));
    onSelect.mockClear();
    editAndSave('Bar 1, note 3, G5', 'jah');
    await flush(300);
    // Save before show: nothing reloads during the wait.
    expect(onSelect).not.toHaveBeenCalled();
    expect(await within(slot()).findByRole('alert', {}, { timeout: 2000 })).toHaveTextContent(
      NOT_SAVED,
    );
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('the saved note stays until the next load, which clears it', async () => {
    okFetch();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    await scanned();
    editAndSave('Bar 1, note 3, G5', 'jah');
    await within(slot()).findByRole('status');
    fireEvent.click(screen.getByRole('radio', { name: /^Soprano/ }));
    expect(within(slot()).getByRole('status')).toHaveTextContent(SAVED);
    openScore(fixture, 'two-parts.musicxml');
    await waitFor(() => expect(within(slot()).queryByRole('status')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Revert to scan' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Download .mxl' })).not.toBeInTheDocument();
  });

  it.each([
    [
      'opening a saved scan',
      () => fireEvent.click(screen.getByRole('button', { name: 'Open page' })),
    ],
    ['a file that fails to load', () => openScore('<nope', 'bad.musicxml')],
  ])('the saved note is cleared by %s', async (_, next) => {
    okFetch();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    await scanned();
    editAndSave('Bar 1, note 3, G5', 'jah');
    await within(slot()).findByRole('status');
    next();
    await waitFor(() => expect(within(slot()).queryByRole('status')).toBeNull());
    await flush();
    expect(
      within(slot()).queryAllByRole('status').length +
        within(slot()).queryAllByRole('alert').length,
    ).toBeLessThanOrEqual(1);
  });
});
