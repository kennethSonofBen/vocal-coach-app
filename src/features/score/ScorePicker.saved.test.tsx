// VC-020: "Download .mxl", Recent scans and reuse of a saved scan. fetch is stubbed; the store is
// in memory (or always fails).
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { strToU8, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fixture from '../../score/fixtures/two-parts.musicxml?raw';
import { createMemoryScanStore, type ScanStore } from '../../score/scanStore.ts';
import { ScorePicker } from './ScorePicker.tsx';

const REUSED =
  'Opened your saved scan of this file. To scan it again, remove it from Recent scans.';
// A fixed mtime: zipSync stamps the current time, so two calls across a 2 s boundary differ.
const mxl = () =>
  zipSync({ 'score.musicxml': strToU8(fixture) }, { mtime: new Date('2000-01-01T00:00:00') });
const png = (bytes = [0x89, 0x50, 0x4e, 0x47]) =>
  new File([new Uint8Array(bytes)], 'page.png', { type: 'image/png' });
const scan = (file = png()) =>
  fireEvent.change(screen.getByLabelText('Scan sheet music'), { target: { files: [file] } });

const failingStore = (): ScanStore => {
  const fail = () => Promise.reject(new Error('storage'));
  return { list: fail, get: fail, put: fail, remove: fail };
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('VC-020: Download .mxl', () => {
  it('downloads the scanned bytes as page.mxl and revokes the URL', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(mxl())));
    const created: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      created.push(blob as Blob);
      return 'blob:test';
    });
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<ScorePicker omrUrl="http://omr.test" scanStore={null} />);
    scan();
    fireEvent.click(await screen.findByRole('button', { name: 'Download .mxl' }));
    expect(click).toHaveBeenCalledTimes(1);
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe('page.mxl');
    expect(new Uint8Array(await created[0].arrayBuffer())).toEqual(mxl());
    expect(revoke).toHaveBeenCalledWith('blob:test');
  });
});

describe('VC-020: Recent scans', () => {
  it('saves a scan, reopens it without fetch, and reuses it for the same file', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(mxl()));
    vi.stubGlobal('fetch', fetchMock);
    const store = createMemoryScanStore();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    scan();
    await screen.findByRole('button', { name: 'Open page' });
    const [saved] = await store.list();
    expect(saved.id).toMatch(/^[0-9a-f]{64}$/);

    scan();
    expect(await screen.findByText(REUSED)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Remove page' }));
    await waitFor(() => expect(screen.queryByText('Recent scans')).not.toBeInTheDocument());
    expect(screen.getByRole('heading', { name: 'Two Parts' })).toBeInTheDocument();
  });

  it('opens a saved entry with no omrUrl', async () => {
    const store = createMemoryScanStore();
    await store.put({ id: 'x', name: 'Ave', savedAt: 1, bytes: mxl().slice().buffer });
    render(<ScorePicker scanStore={store} />);
    const list = await screen.findByRole('region', { name: 'Recent scans' });
    expect(within(list).getByText('Ave')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open Ave' }));
    expect(await screen.findByRole('heading', { name: 'Two Parts' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download .mxl' })).toBeInTheDocument();
    await waitFor(async () => expect((await store.list())[0].savedAt).toBeGreaterThan(1));
  });

  it('a failing store never breaks scanning', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(mxl()));
    vi.stubGlobal('fetch', fetchMock);
    render(<ScorePicker omrUrl="http://omr.test" scanStore={failingStore()} />);
    scan();
    expect(await screen.findByRole('button', { name: 'Download .mxl' })).toBeInTheDocument();
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('Recent scans')).not.toBeInTheDocument();
  });

  it('with scanStore null, fetch is called synchronously', () => {
    const fetchMock = vi.fn(() => new Promise<Response>(() => {}));
    vi.stubGlobal('fetch', fetchMock);
    render(<ScorePicker omrUrl="http://omr.test" scanStore={null} />);
    scan();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
