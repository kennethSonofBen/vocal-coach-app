// VC-048: editing a score opened with "Open score". The row (Download score and the three
// editors, no Revert), downloads under the opened name in the opened format, the applied note,
// and that nothing reaches the scan store. Stores are in memory; no network is used.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fixture from '../../score/fixtures/two-parts.musicxml?raw';
import { createMemoryScanStore, type ScanStore } from '../../score/scanStore.ts';
import { ScorePicker } from './ScorePicker.tsx';

const APPLIED = 'Changes applied. Use Download score to keep the edited file.';
const ROW = ['Download score', 'Edit lyrics', 'Edit details', 'Edit notes'];
const CONTAINER = `<?xml version="1.0" encoding="UTF-8"?>
<container><rootfiles><rootfile full-path="score.musicxml"/></rootfiles></container>`;
/** A `.mxl` with a `mimetype` entry first, a container and the score. */
const MXL = zipSync({
  mimetype: [strToU8('application/vnd.recordare.musicxml'), { level: 0 }],
  'META-INF/container.xml': strToU8(CONTAINER),
  'score.musicxml': strToU8(fixture),
});
const OTHER = fixture.replace(
  '<work-title>Two Parts</work-title>',
  '<work-title>Other</work-title>',
);

const openScore = (content: BlobPart, name: string) =>
  fireEvent.change(screen.getByLabelText('Open score'), {
    target: { files: [new File([content], name)] },
  });
const heading = (name = 'Two Parts') => screen.findByRole('heading', { name }, { timeout: 5000 });
const flush = (ms = 30) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const button = (name: string) => screen.getByRole('button', { name });
const slot = () => document.querySelector('.score-picker__status') as HTMLElement;
const row = () => document.querySelector('.score-picker__file-actions') as HTMLElement;
const field = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement;
const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
const textOf = async (blob: Blob) => strFromU8(await bytesOf(blob));
const isZipBytes = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4;

/** Captures what downloadFile saves: the blobs and the anchors' download names. */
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

/** Downloads the current file and returns its name and blob. */
function download(captured: ReturnType<typeof captureDownloads>) {
  fireEvent.click(button('Download score'));
  return { name: captured.names().at(-1)!, blob: captured.blobs.at(-1)! };
}

const renameAndSave = (name: string) => {
  fireEvent.click(button('Edit details'));
  fireEvent.change(field('Name of part 1'), { target: { value: name } });
  fireEvent.click(button('Save details'));
};

/** A spying store: every method of a memory store, with `put` counted. */
function spyStore(): ScanStore {
  const store = createMemoryScanStore();
  vi.spyOn(store, 'put');
  return store;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('VC-048: the row of an opened score', () => {
  it.each(['two-parts.musicxml', 'two-parts.xml', 'two-parts.mxl'])(
    'shows Download score and the three editors for %s, all enabled, without Revert',
    async (name) => {
      render(<ScorePicker scanStore={createMemoryScanStore()} />);
      openScore(name.endsWith('.mxl') ? MXL : fixture, name);
      await heading();
      const buttons = within(row()).getAllByRole('button');
      expect(buttons.map((b) => b.textContent)).toEqual(ROW);
      for (const b of buttons) {
        expect(b).toHaveClass('btn', 'btn--secondary');
        expect(b).toBeEnabled();
      }
      expect(screen.queryByRole('button', { name: 'Revert to scan' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Download .mxl' })).toBeNull();
    },
  );

  it('shows no scanned or reused notice, before or after an edit', async () => {
    render(<ScorePicker scanStore={null} />);
    openScore(fixture, 'two-parts.musicxml');
    await heading();
    expect(screen.queryByText(/Scanned score/)).toBeNull();
    expect(screen.queryByText(/Opened your saved scan/)).toBeNull();
    renameAndSave('Sopran');
    await within(slot()).findByRole('status');
    expect(screen.queryByText(/Scanned score/)).toBeNull();
    expect(screen.queryByText(/Opened your saved scan/)).toBeNull();
  });

  it('a file that fails to load keeps the loaded score and its row', async () => {
    render(<ScorePicker scanStore={null} />);
    openScore(fixture, 'two-parts.musicxml');
    await heading();
    openScore('<nope', 'bad.musicxml');
    await within(slot()).findByRole('alert');
    expect(screen.getByRole('heading', { name: 'Two Parts' })).toBeInTheDocument();
    expect(
      within(row())
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(ROW);
  });
});

describe('VC-048: Download score before any edit', () => {
  it.each([
    ['two-parts.musicxml', strToU8(fixture)],
    ['two-parts.xml', strToU8(fixture)],
    ['two-parts.mxl', MXL],
  ])('gives the opened bytes of %s, byte for byte, under the opened name', async (name, bytes) => {
    const captured = captureDownloads();
    render(<ScorePicker scanStore={null} />);
    openScore(bytes, name);
    await heading();
    const saved = download(captured);
    expect(saved.name).toBe(name);
    expect(Array.from(await bytesOf(saved.blob))).toEqual(Array.from(bytes));
  });
});

describe('VC-048: editing an opened file', () => {
  it('plain: Edit details applies the rename, keeps the part, notes it and returns focus', async () => {
    const captured = captureDownloads();
    render(<ScorePicker scanStore={null} />);
    openScore(fixture, 'two-parts.musicxml');
    await heading();
    fireEvent.click(screen.getByRole('radio', { name: /^Tenor/ }));
    renameAndSave('Sopran');
    expect(await within(slot()).findByRole('status')).toHaveTextContent(APPLIED);
    expect(within(slot()).getByRole('status')).toHaveClass('banner', 'banner--info');
    expect(screen.getByRole('radio', { name: /^Sopran:/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^Tenor/ })).toBeChecked();
    expect(document.activeElement).toBe(button('Edit details'));

    const saved = download(captured);
    expect(saved.name).toBe('two-parts.musicxml');
    const bytes = await bytesOf(saved.blob);
    expect(isZipBytes(bytes)).toBe(false);
    const text = strFromU8(bytes);
    expect(text.startsWith('<?xml')).toBe(true);
    expect(text).toContain('<part-name>Sopran</part-name>');

    // Opening the downloaded file again shows the rename.
    openScore(bytes, saved.name);
    await waitFor(() => expect(within(slot()).queryByRole('status')).toBeNull());
    expect(screen.getByRole('radio', { name: /^Sopran:/ })).toBeInTheDocument();
  });

  it('zip: the edited download is a zip with every entry, mimetype first', async () => {
    const captured = captureDownloads();
    render(<ScorePicker scanStore={null} />);
    openScore(MXL, 'two-parts.mxl');
    await heading();
    renameAndSave('Sopran');
    await within(slot()).findByRole('status');
    const saved = download(captured);
    expect(saved.name).toBe('two-parts.mxl');
    const bytes = await bytesOf(saved.blob);
    expect(isZipBytes(bytes)).toBe(true);
    const entries = unzipSync(bytes);
    expect(Object.keys(entries)).toEqual(['mimetype', 'META-INF/container.xml', 'score.musicxml']);
    expect(strFromU8(entries['score.musicxml'])).toContain('<part-name>Sopran</part-name>');

    openScore(bytes, saved.name);
    await waitFor(() => expect(within(slot()).queryByRole('status')).toBeNull());
    expect(screen.getByRole('radio', { name: /^Sopran:/ })).toBeInTheDocument();
  });

  it('a file opened as name.xml downloads as name.xml after an edit', async () => {
    const captured = captureDownloads();
    render(<ScorePicker scanStore={null} />);
    openScore(fixture, 'Hymn.xml');
    await heading();
    renameAndSave('Sopran');
    await within(slot()).findByRole('status');
    const saved = download(captured);
    expect(saved.name).toBe('Hymn.xml');
    expect(await textOf(saved.blob)).toContain('<part-name>Sopran</part-name>');
  });

  it('Edit lyrics: a save applies the syllable, and Download gives it', async () => {
    const captured = captureDownloads();
    render(<ScorePicker scanStore={null} />);
    openScore(fixture, 'two-parts.musicxml');
    await heading();
    fireEvent.click(button('Edit lyrics'));
    expect(screen.getByRole('dialog', { name: 'Edit lyrics: Two Parts' })).toBeInTheDocument();
    fireEvent.change(field('Bar 1, note 3, G5'), { target: { value: 'jah' } });
    fireEvent.click(button('Save lyrics'));
    expect(await within(slot()).findByRole('status')).toHaveTextContent(APPLIED);
    expect(document.activeElement).toBe(button('Edit lyrics'));
    expect(await textOf(download(captured).blob)).toContain('<text>jah</text>');
  });

  it('Edit notes: a save applies the pitch, and Download gives it', async () => {
    const captured = captureDownloads();
    render(<ScorePicker scanStore={null} />);
    openScore(fixture, 'two-parts.musicxml');
    await heading();
    fireEvent.click(button('Edit notes'));
    const dialog = screen.getByRole('dialog', { name: 'Edit notes: Two Parts' });
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Bar' }), {
      target: { value: '2' },
    });
    const note = within(dialog).getByRole('group', { name: 'Voice 1, note 2' });
    fireEvent.change(within(note).getByRole('combobox', { name: 'Accidental' }), {
      target: { value: '0' },
    });
    fireEvent.click(button('Save notes'));
    expect(await within(slot()).findByRole('status')).toHaveTextContent(APPLIED);
    expect(document.activeElement).toBe(button('Edit notes'));
    const before = fixture.split('<step>F</step><alter>1</alter>').length;
    const text = await textOf(download(captured).blob);
    expect(text.split('<step>F</step><alter>1</alter>').length).toBe(before - 1);
    expect(text).toContain('<pitch><step>F</step><octave>4</octave></pitch>');
  });

  it('a second edit starts from the first edit’s bytes', async () => {
    const captured = captureDownloads();
    render(<ScorePicker scanStore={null} />);
    openScore(fixture, 'two-parts.musicxml');
    await heading();
    renameAndSave('Sopran');
    await within(slot()).findByRole('status');
    fireEvent.click(button('Edit details'));
    expect(field('Name of part 1').value).toBe('Sopran');
    fireEvent.change(field('Name of part 2'), { target: { value: 'Tenore' } });
    fireEvent.click(button('Save details'));
    await waitFor(() =>
      expect(screen.getByRole('radio', { name: /^Tenore:/ })).toBeInTheDocument(),
    );
    const text = await textOf(download(captured).blob);
    expect(text).toContain('<part-name>Sopran</part-name>');
    expect(text).toContain('<part-name>Tenore</part-name>');
  });

  // Escape closes only an unchanged dialog (VC-041), so the Escape case changes no field.
  it.each([
    [
      'Close without saving',
      () => {
        fireEvent.change(field('Name of part 1'), { target: { value: 'Sopran' } });
        fireEvent.click(button('Close without saving'));
      },
    ],
    ['Escape', () => fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })],
  ])('%s changes nothing and returns focus', async (_, close) => {
    const captured = captureDownloads();
    render(<ScorePicker scanStore={null} />);
    openScore(fixture, 'two-parts.musicxml');
    await heading();
    fireEvent.click(button('Edit details'));
    close();
    expect(screen.queryByRole('dialog')).toBeNull();
    await flush();
    expect(within(slot()).queryByRole('status')).toBeNull();
    expect(document.activeElement).toBe(button('Edit details'));
    expect(await textOf(download(captured).blob)).toBe(fixture);
  });

  it('writes nothing to the scan store', async () => {
    const store = spyStore();
    render(<ScorePicker scanStore={store} />);
    openScore(fixture, 'two-parts.musicxml');
    await heading();
    renameAndSave('Sopran');
    await within(slot()).findByRole('status');
    await flush();
    expect(store.put).not.toHaveBeenCalled();
    expect(await store.list()).toEqual([]);
    expect(screen.queryByRole('heading', { name: 'Recent scans' })).toBeNull();
  });

  it('the next load clears the note, and Download gives the new file', async () => {
    const captured = captureDownloads();
    render(<ScorePicker scanStore={null} />);
    openScore(fixture, 'two-parts.musicxml');
    await heading();
    renameAndSave('Sopran');
    await within(slot()).findByRole('status');
    openScore(OTHER, 'other.musicxml');
    await heading('Other');
    expect(within(slot()).queryByRole('status')).toBeNull();
    const saved = download(captured);
    expect(saved.name).toBe('other.musicxml');
    expect(await textOf(saved.blob)).toBe(OTHER);
  });

  it('a newer Open score during an edit wins: the edit is never shown', async () => {
    const onClear = vi.fn();
    render(<ScorePicker scanStore={null} onClear={onClear} />);
    openScore(fixture, 'two-parts.musicxml');
    await heading();
    onClear.mockClear();
    renameAndSave('Sopran');
    openScore(OTHER, 'other.musicxml');
    await heading('Other');
    await flush(100);
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('radio', { name: /^Sopran:/ })).toBeNull();
    expect(within(slot()).queryByRole('status')).toBeNull();
  });
});
