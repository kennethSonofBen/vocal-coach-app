// VC-043: "Edit notes" in ScorePicker: the button in the Download row, focus, and VC-041's save
// flow with the notes status text. fetch is stubbed (no network); stores are in memory.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fixture from '../../score/fixtures/two-parts.musicxml?raw';
import { createMemoryScanStore, type ScanStore } from '../../score/scanStore.ts';
import { ScorePicker } from './ScorePicker.tsx';

/** SHA-256 of the three bytes "abc" (FIPS 180-2 test vector). */
const SHA_ABC = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
const NOTES_SAVED = 'Your note changes are saved.';
const NOT_SAVED =
  'Your changes could not be saved in Recent scans. Use Download .mxl to keep them.';
const MXL = zipSync({ 'score.musicxml': strToU8(fixture) });

const scan = () =>
  fireEvent.change(screen.getByLabelText('Scan sheet music'), {
    target: { files: [new File(['abc'], 'page.png', { type: 'image/png' })] },
  });
const heading = () => screen.findByRole('heading', { name: 'Two Parts' }, { timeout: 5000 });
const scanned = async () => {
  scan();
  await heading();
};
const flush = (ms = 30) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const notesButton = () => screen.getByRole('button', { name: 'Edit notes' });
const dialog = () => screen.getByRole('dialog', { name: 'Edit notes: Two Parts' });
const slot = () => document.querySelector('.score-picker__status') as HTMLElement;
const xmlOf = (bytes: ArrayBuffer | Uint8Array) =>
  strFromU8(unzipSync(new Uint8Array(bytes))['score.musicxml']);

const okFetch = () =>
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(MXL))),
  );

/** Bar 2 of the Soprano: note 2 F♯4 becomes F4 (example A), then Save notes. */
const naturalAndSave = () => {
  fireEvent.click(notesButton());
  fireEvent.change(within(dialog()).getByRole('combobox', { name: 'Bar' }), {
    target: { value: '2' },
  });
  // A string name matches the whole name, so this is not "Voice 1, note 2, chord 2".
  const row = within(dialog()).getByRole('group', { name: 'Voice 1, note 2' });
  fireEvent.change(within(row).getByRole('combobox', { name: 'Accidental' }), {
    target: { value: '0' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save notes' }));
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

describe('VC-043: the Edit notes button', () => {
  it('sits between Edit details and Revert to scan after a fresh scan', async () => {
    okFetch();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    await scanned();
    const download = screen.getByRole('button', { name: 'Download .mxl' });
    expect(notesButton()).toHaveClass('btn', 'btn--secondary');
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
    expect(notesButton()).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open page' }));
    await waitFor(() => expect(screen.queryByText(/Opened your saved scan/)).toBeNull());
    expect(notesButton()).toBeInTheDocument();
  });

  it('is offered for a score opened with Open score', async () => {
    render(<ScorePicker omrUrl="http://omr.test" scanStore={createMemoryScanStore()} />);
    fireEvent.change(screen.getByLabelText('Open score'), {
      target: { files: [new File([fixture], 'two-parts.musicxml')] },
    });
    await heading();
    expect(screen.getByRole('button', { name: 'Edit notes' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Revert to scan' })).toBeNull();
  });

  it('opens the dialog, focuses the first Step, and gives focus back to Edit notes', async () => {
    okFetch();
    const store = createMemoryScanStore();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    await scanned();
    const before = await store.get(SHA_ABC);
    fireEvent.click(notesButton());
    expect(dialog()).toHaveAttribute('aria-modal', 'true');
    expect(document.activeElement).toBe(
      within(dialog()).getAllByRole('combobox', { name: 'Step' })[0],
    );
    fireEvent.click(screen.getByRole('button', { name: 'Close without saving' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(notesButton());
    await flush();
    expect(await store.get(SHA_ABC)).toEqual(before);
    expect(within(slot()).queryByRole('status')).toBeNull();
  });
});

describe('VC-043: saving', () => {
  it('saves into the same entry, enables Revert, relabels the part and says it is saved', async () => {
    okFetch();
    const store = createMemoryScanStore();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    await scanned();
    fireEvent.click(screen.getByRole('radio', { name: /^Soprano/ }));
    expect(screen.getByRole('button', { name: 'Revert to scan' })).toBeDisabled();

    naturalAndSave();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(notesButton());
    expect(await within(slot()).findByRole('status')).toHaveTextContent(NOTES_SAVED);
    expect(screen.getByRole('radio', { name: 'Soprano: 6 notes, F4–G5' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Revert to scan' })).toBeEnabled();

    const after = (await store.get(SHA_ABC))!;
    expect(after.original).toBeDefined();
    expect(xmlOf(after.bytes)).toContain('<pitch><step>F</step><octave>4</octave></pitch>');
    expect(xmlOf(after.original!)).toContain(
      '<pitch><step>F</step><alter>1</alter><octave>4</octave></pitch>',
    );
    expect(await store.list()).toHaveLength(1);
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
    naturalAndSave();
    expect(await within(slot()).findByRole('alert')).toHaveTextContent(NOT_SAVED);
    expect(within(slot()).queryByRole('status')).toBeNull();
    expect(screen.getByRole('radio', { name: 'Soprano: 6 notes, F4–G5' })).toBeInTheDocument();
  });

  it('Download .mxl after a save gives the new bytes', async () => {
    okFetch();
    const store = createMemoryScanStore();
    const blobs = captureDownloads();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    await scanned();
    naturalAndSave();
    await within(slot()).findByRole('status');
    fireEvent.click(screen.getByRole('button', { name: 'Download .mxl' }));
    const downloaded = new Uint8Array(await blobs[0].arrayBuffer());
    expect(Array.from(downloaded)).toEqual(
      Array.from(new Uint8Array((await store.get(SHA_ABC))!.bytes)),
    );
    expect(xmlOf(downloaded)).toContain('<pitch><step>F</step><octave>4</octave></pitch>');
  });
});
