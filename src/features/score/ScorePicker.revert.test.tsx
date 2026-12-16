// VC-045: "Revert to scan" in ScorePicker: the original kept by edit saves, the button's place
// and state, the confirm dialog, and the revert's save flow. fetch is stubbed (no network);
// stores are in memory or wrap the memory store.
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
const REUSED =
  'Opened your saved scan of this file. To scan it again, remove it from Recent scans.';
const REVERTED = 'Reverted to the original scan.';
const DETAILS_SAVED = 'Your part name and tempo changes are saved.';
const LYRICS_SAVED = 'Your lyric changes are saved.';
const NOT_SAVED =
  'Your changes could not be saved in Recent scans. Use Download .mxl to keep them.';
const DESCRIPTION =
  'This puts back the score as it was scanned. Your lyric, part name and tempo edits will be lost. To keep them, use Download .mxl first.';
/** The OMR response: two-parts.musicxml zipped. */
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
const button = (name: string) => screen.getByRole('button', { name });
const revertButton = () => button('Revert to scan');
const confirmDialog = () => screen.getByRole('alertdialog', { name: 'Revert to the scan?' });
const field = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement;
const slot = () => document.querySelector('.score-picker__status') as HTMLElement;
const xmlOf = (bytes: ArrayBuffer | Uint8Array) =>
  strFromU8(unzipSync(new Uint8Array(bytes))['score.musicxml']);
const arr = (bytes: ArrayBuffer | Uint8Array | undefined) =>
  bytes && Array.from(new Uint8Array(bytes));

const okFetch = () => {
  const fetchMock = vi.fn(() => Promise.resolve(new Response(MXL)));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

const saveDetails = (values: Record<string, string>) => {
  fireEvent.click(button('Edit details'));
  for (const [name, value] of Object.entries(values)) {
    fireEvent.change(field(name), { target: { value } });
  }
  fireEvent.click(button('Save details'));
};
const saveLyrics = (name: string, value: string) => {
  fireEvent.click(button('Edit lyrics'));
  fireEvent.change(field(name), { target: { value } });
  fireEvent.click(button('Save lyrics'));
};
const statusText = async (text: string) =>
  expect(await within(slot()).findByRole('status')).toHaveTextContent(text);

/** Opens the confirm dialog and discards the edits. */
const revert = () => {
  fireEvent.click(revertButton());
  fireEvent.click(button('Discard edits'));
};

/** A memory store whose `put` can be made to fail or to wait for `release`. */
function controlledStore() {
  const inner = createMemoryScanStore();
  let mode: 'ok' | 'fail' | 'hold' = 'ok';
  let release: () => void = () => {};
  const store: ScanStore = {
    ...inner,
    put: (scan) => {
      if (mode === 'fail') return Promise.reject(new Error('quota'));
      if (mode === 'hold')
        return new Promise<void>((resolve) => {
          release = () => void inner.put(scan).then(resolve);
        });
      return inner.put(scan);
    },
  };
  return {
    store,
    inner,
    setMode: (m: typeof mode) => (mode = m),
    release: () => release(),
  };
}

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

describe('VC-045: the Revert to scan button', () => {
  it('comes last in the Download row, as a secondary button, disabled on a fresh scan', async () => {
    okFetch();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    await scanned();
    const row = button('Download .mxl').parentElement!;
    expect(
      within(row)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Download .mxl', 'Edit lyrics', 'Edit details', 'Edit notes', 'Revert to scan']);
    expect(revertButton()).toHaveClass('btn', 'btn--secondary');
    expect(revertButton()).toBeDisabled();
  });

  it('is not offered for a score opened with Open score', async () => {
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    openScore(fixture, 'two-parts.musicxml');
    await heading();
    expect(screen.queryByRole('button', { name: 'Revert to scan' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit details' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit lyrics' })).toBeNull();
  });

  it('turns enabled after a details save, and the entry keeps the scan as original', async () => {
    okFetch();
    const store = createMemoryScanStore();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    await scanned();
    expect('original' in (await store.get(SHA_ABC))!).toBe(false);
    saveDetails({ 'Name of part 1': 'Sopran' });
    await statusText(DETAILS_SAVED);
    expect(revertButton()).toBeEnabled();
    const entry = (await store.get(SHA_ABC))!;
    expect(entry).toMatchObject({ id: SHA_ABC, name: 'page' });
    expect(xmlOf(entry.bytes)).toContain('<part-name>Sopran</part-name>');
    expect(arr(entry.original)).toEqual(Array.from(MXL));
  });

  it('turns enabled after a lyric save, and the entry keeps the scan as original', async () => {
    okFetch();
    const store = createMemoryScanStore();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    await scanned();
    saveLyrics('Bar 1, note 3, G5', 'jah');
    await statusText(LYRICS_SAVED);
    expect(revertButton()).toBeEnabled();
    const entry = (await store.get(SHA_ABC))!;
    expect(xmlOf(entry.bytes)).toContain('<text>jah</text>');
    expect(arr(entry.original)).toEqual(Array.from(MXL));
  });

  it('keeps the first scan as original over two saves', async () => {
    okFetch();
    const store = createMemoryScanStore();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    await scanned();
    saveDetails({ 'Name of part 1': 'Sopran' });
    await statusText(DETAILS_SAVED);
    const first = (await store.get(SHA_ABC))!;
    saveLyrics('Bar 1, note 3, G5', 'jah');
    await statusText(LYRICS_SAVED);
    const second = (await store.get(SHA_ABC))!;
    expect(xmlOf(second.bytes)).toContain('<text>jah</text>');
    expect(xmlOf(second.bytes)).toContain('<part-name>Sopran</part-name>');
    expect(arr(second.original)).toEqual(Array.from(MXL));
    expect(arr(second.original)).not.toEqual(arr(first.bytes));
  });

  it('a pre-VC-045 edited entry (no original) opens disabled; editing it keeps the bytes it opened with', async () => {
    const store = createMemoryScanStore();
    const edited = zipSync({
      'score.musicxml': strToU8(fixture.replace('<part-name>Tenor<', '<part-name>Tenore<')),
    });
    await store.put({ id: 'old', name: 'old', savedAt: 1, bytes: edited.slice().buffer });
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open old' }));
    await heading();
    expect(revertButton()).toBeDisabled();
    saveDetails({ 'Name of part 1': 'Sopran' });
    await statusText(DETAILS_SAVED);
    expect(revertButton()).toBeEnabled();
    expect(arr((await store.get('old'))!.original)).toEqual(Array.from(edited));
  });

  it('is enabled after a reused scan and after opening from Recent scans', async () => {
    const fetchMock = okFetch();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    await scanned();
    saveDetails({ 'Name of part 1': 'Sopran' });
    await statusText(DETAILS_SAVED);
    scan();
    await screen.findByText(REUSED);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(revertButton()).toBeEnabled();
    fireEvent.click(button('Open page'));
    await waitFor(() => expect(screen.queryByText(REUSED)).toBeNull());
    expect(revertButton()).toBeEnabled();
  });

  it('is disabled on a fresh scan without a store too', async () => {
    okFetch();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={null} />);
    await scanned();
    expect(revertButton()).toBeDisabled();
  });
});

describe('VC-045: the confirm dialog', () => {
  const edited = async () => {
    okFetch();
    const store = createMemoryScanStore();
    const onClear = vi.fn();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} onClear={onClear} />);
    await scanned();
    saveDetails({ 'Name of part 1': 'Sopran' });
    await statusText(DETAILS_SAVED);
    return { store, onClear };
  };

  it('opens with its text and focus on Keep my edits', async () => {
    await edited();
    fireEvent.click(revertButton());
    expect(confirmDialog()).toHaveAttribute('aria-modal', 'true');
    expect(confirmDialog()).toHaveAccessibleDescription(DESCRIPTION);
    expect(document.activeElement).toBe(button('Keep my edits'));
    expect(document.querySelector('.score-picker')!.lastElementChild).toContainElement(
      confirmDialog(),
    );
  });

  it.each([
    ['Keep my edits', () => fireEvent.click(button('Keep my edits'))],
    ['Escape', () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' })],
  ])('%s closes it, changes nothing and returns focus to Revert to scan', async (_, close) => {
    const { store, onClear } = await edited();
    const before = await store.get(SHA_ABC);
    onClear.mockClear();
    fireEvent.click(revertButton());
    close();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(revertButton());
    await flush();
    expect(onClear).not.toHaveBeenCalled();
    expect(await store.get(SHA_ABC)).toEqual(before);
    expect(within(slot()).getByRole('status')).toHaveTextContent(DETAILS_SAVED);
    expect(screen.getByRole('radio', { name: /^Sopran: / })).toBeInTheDocument();
    expect(revertButton()).toBeEnabled();
  });
});

describe('VC-045: Discard edits', () => {
  it('puts the scan back, keeps the selection and notice, says so, and disables Revert', async () => {
    okFetch();
    const store = createMemoryScanStore();
    const onSelect = vi.fn();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} onSelect={onSelect} />);
    await scanned();
    saveDetails({ 'Name of part 1': 'Sopran', 'BPM from bar 0': '60' });
    await statusText(DETAILS_SAVED);
    fireEvent.click(screen.getByRole('radio', { name: /^Tenor/ }));
    const voice2 = within(screen.getByRole('group', { name: 'Voices' })).getAllByRole('radio')[2];
    fireEvent.click(voice2);
    const before = (await store.get(SHA_ABC))!;
    vi.spyOn(Date, 'now').mockReturnValue(before.savedAt + 60_000);
    onSelect.mockClear();

    revert();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(button('Edit details'));
    await statusText(REVERTED);

    const after = (await store.get(SHA_ABC)) as SavedScan;
    expect(after).toEqual({
      id: SHA_ABC,
      name: 'page',
      savedAt: before.savedAt + 60_000,
      bytes: expect.any(ArrayBuffer) as unknown,
    });
    expect(arr(after.bytes)).toEqual(Array.from(MXL));
    expect(screen.getByRole('radio', { name: /^Soprano: / })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /^Sopran: / })).toBeNull();
    expect(screen.getByRole('radio', { name: /^Tenor/ })).toBeChecked();
    expect(
      within(screen.getByRole('group', { name: 'Voices' })).getAllByRole('radio')[2],
    ).toBeChecked();
    expect(onSelect).toHaveBeenCalledTimes(1);
    const [score, partId, voice] = onSelect.mock.calls[0] as [Score, string, string];
    expect([partId, voice]).toEqual(['P2', '2']);
    expect(score.tempos).toEqual([{ startQuarter: 0, bpm: 80 }]);
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    expect(screen.queryByText(REUSED)).toBeNull();
    expect(revertButton()).toBeDisabled();
    expect(document.activeElement).toBe(button('Edit details'));

    // Edit details shows the scan's values again.
    fireEvent.click(button('Edit details'));
    expect(field('Name of part 1').value).toBe('Soprano');
    expect(field('BPM from bar 0').value).toBe('80');
  });

  it('keeps the reused notice', async () => {
    okFetch();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    await scanned();
    scan();
    await screen.findByText(REUSED);
    saveDetails({ 'Name of part 1': 'Sopran' });
    await statusText(DETAILS_SAVED);
    expect(screen.getByText(REUSED)).toBeInTheDocument();
    revert();
    await statusText(REVERTED);
    expect(screen.getByText(REUSED)).toBeInTheDocument();
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
  });

  it('the reverted note stays until the next load', async () => {
    okFetch();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    await scanned();
    saveDetails({ 'Name of part 1': 'Sopran' });
    await statusText(DETAILS_SAVED);
    revert();
    await statusText(REVERTED);
    fireEvent.click(screen.getByRole('radio', { name: /^Soprano/ }));
    expect(within(slot()).getByRole('status')).toHaveTextContent(REVERTED);
    openScore(fixture, 'two-parts.musicxml');
    await waitFor(() => expect(within(slot()).queryByRole('status')).toBeNull());
  });

  it('Download .mxl after a revert gives the scan bytes, byte for byte', async () => {
    okFetch();
    const blobs = captureDownloads();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    await scanned();
    saveLyrics('Bar 1, note 3, G5', 'jah');
    await statusText(LYRICS_SAVED);
    revert();
    await statusText(REVERTED);
    fireEvent.click(button('Download .mxl'));
    expect(arr(await blobs[0].arrayBuffer())).toEqual(Array.from(MXL));
  });

  it('when put fails, the scan is still shown and the slot shows the alert', async () => {
    okFetch();
    const { store, inner, setMode } = controlledStore();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    await scanned();
    saveDetails({ 'Name of part 1': 'Sopran' });
    await statusText(DETAILS_SAVED);
    setMode('fail');
    revert();
    expect(await within(slot()).findByRole('alert')).toHaveTextContent(NOT_SAVED);
    expect(within(slot()).queryByRole('status')).toBeNull();
    expect(screen.getByRole('radio', { name: /^Soprano: / })).toBeInTheDocument();
    // The store still holds the edit.
    expect(xmlOf((await inner.get(SHA_ABC))!.bytes)).toContain('<part-name>Sopran</part-name>');
  });

  it('a newer Open score started during the revert save wins', async () => {
    okFetch();
    const { store, setMode, release } = controlledStore();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    await scanned();
    saveDetails({ 'Name of part 1': 'Sopran' });
    await statusText(DETAILS_SAVED);
    setMode('hold');
    revert();
    await flush();
    openScore(fixture, 'two-parts.musicxml');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Download .mxl' })).toBeNull());
    release();
    await flush(600);
    expect(screen.queryByRole('button', { name: 'Download .mxl' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Revert to scan' })).toBeNull();
    expect(within(slot()).queryByRole('status')).toBeNull();
    expect(within(slot()).queryByRole('alert')).toBeNull();
  });
});
