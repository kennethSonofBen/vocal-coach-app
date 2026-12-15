// VC-015 acceptance criteria for "Scan sheet music" beyond ScorePicker.scan.test.tsx: request
// wiring, the shared "Open score" path (auto-select of the performed score), stale results after
// Cancel, unreachable service, and recovery after errors. fetch is stubbed; no network.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { strToU8, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fixture from '../../score/fixtures/two-parts.musicxml?raw';
import repeatA4 from '../../../e2e/fixtures/repeat-a4.musicxml?raw';
import { ScorePicker } from './ScorePicker.tsx';

const NOTICE =
  'Scanned score: notes, rhythms and lyrics may be wrong. Check them against the original.';
const HINT = 'Convert your PDF or photo to .mxl with Audiveris or MuseScore and open it above.';
const mxlOf = (xml: string) => zipSync({ 'score.musicxml': strToU8(xml) });
const png = () =>
  new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'page.png', { type: 'image/png' });

const scanInput = () => screen.getByLabelText('Scan sheet music');
const scan = (files: File[] = [png()]) => fireEvent.change(scanInput(), { target: { files } });
const open = (content: string, name: string) =>
  fireEvent.change(screen.getByLabelText('Open score'), {
    target: { files: [new File([content], name)] },
  });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('VC-015 AC: scan request', () => {
  it('POSTs the picked file to <omrUrl>/convert', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(mxlOf(fixture)));
    vi.stubGlobal('fetch', fetchMock);
    render(<ScorePicker omrUrl="http://omr.test/" />);
    const file = png();
    scan([file]);
    await screen.findByRole('heading', { name: 'Two Parts' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.lastCall!;
    expect(url).toBe('http://omr.test/convert');
    expect(init).toMatchObject({ method: 'POST', body: file });
  });

  it.each([
    ['undefined', undefined],
    ['an empty string', ''],
  ])('with omrUrl %s the input is disabled and no request is made', (_, omrUrl) => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(<ScorePicker omrUrl={omrUrl} />);
    expect(scanInput()).toBeDisabled();
    expect(screen.getByText(/Scanning needs an OMR service/)).toBeInTheDocument();
    scan();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('with omrUrl there is no "needs an OMR service" note', () => {
    render(<ScorePicker omrUrl="http://omr.test" />);
    expect(screen.queryByText(/Scanning needs an OMR service/)).not.toBeInTheDocument();
  });

  it('picking no file does nothing', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(<ScorePicker omrUrl="http://omr.test" />);
    scan([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('VC-015 AC: success goes through the "Open score" path', () => {
  it('unrolls, calls onClear, then auto-selects the only part with the performed score', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(mxlOf(repeatA4))));
    const onClear = vi.fn();
    const onSelect = vi.fn();
    render(<ScorePicker omrUrl="http://omr.test" onClear={onClear} onSelect={onSelect} />);
    scan();
    expect(await screen.findByRole('heading', { name: 'Repeat A4' })).toBeInTheDocument();
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    expect(screen.getByText(/Selected part: Voice/)).toBeInTheDocument();
    expect(onSelect).toHaveBeenCalledTimes(1);
    const [performed, partId] = onSelect.mock.lastCall!;
    expect(partId).toBe('P1');
    // The fixture writes 8 notes inside a repeat, so the performed score has 16.
    expect(performed.parts[0].notes).toHaveLength(16);
    expect(onClear.mock.invocationCallOrder[0]).toBeLessThan(onSelect.mock.invocationCallOrder[0]);
  });

  it('clears the status and re-enables both inputs after success', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(mxlOf(fixture))));
    render(<ScorePicker omrUrl="http://omr.test" />);
    scan();
    await screen.findByRole('heading', { name: 'Two Parts' });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(scanInput()).toBeEnabled();
    expect(screen.getByLabelText('Open score')).toBeEnabled();
  });

  it('a score opened normally shows no scanned notice', async () => {
    render(<ScorePicker omrUrl="http://omr.test" />);
    open(fixture, 'two-parts.musicxml');
    await screen.findByRole('heading', { name: 'Two Parts' });
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });

  it('a successful scan clears an earlier alert', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ error: 'Scanning took too long.' }, { status: 504 }))
        .mockResolvedValueOnce(new Response(mxlOf(fixture))),
    );
    render(<ScorePicker omrUrl="http://omr.test" />);
    scan();
    expect(await screen.findByRole('alert')).toHaveTextContent('Scanning took too long.');
    scan();
    await screen.findByRole('heading', { name: 'Two Parts' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('VC-015 AC: errors', () => {
  it('an unreachable service shows the message plus the fallback hint', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    render(<ScorePicker omrUrl="http://omr.test" />);
    scan();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The scanning service could not be reached.');
    expect(alert).toHaveTextContent(HINT);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(scanInput()).toBeEnabled();
  });

  it('a scanned file the loader rejects keeps the previously loaded score and selection', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('not music')));
    const onClear = vi.fn();
    render(<ScorePicker omrUrl="http://omr.test" onClear={onClear} />);
    open(repeatA4, 'repeat-a4.musicxml');
    await screen.findByText(/Selected part: Voice/);
    onClear.mockClear();
    scan();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(HINT);
    expect(screen.getByRole('heading', { name: 'Repeat A4' })).toBeInTheDocument();
    expect(screen.getByText(/Selected part: Voice/)).toBeInTheDocument();
    expect(onClear).not.toHaveBeenCalled();
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });
});

describe('VC-015 AC: Cancel', () => {
  it('ignores a response that arrives after Cancel', async () => {
    let respond!: (r: Response) => void;
    // A fetch that ignores the abort signal, as if the response was already on its way.
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>((resolve) => (respond = resolve))),
    );
    const onClear = vi.fn();
    render(<ScorePicker omrUrl="http://omr.test" onClear={onClear} />);
    scan();
    await screen.findByRole('status');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await act(async () => respond(new Response(mxlOf(fixture))));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('heading', { name: 'Two Parts' })).not.toBeInTheDocument();
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    expect(onClear).not.toHaveBeenCalled();
  });

  it('ignores an error that arrives after Cancel', async () => {
    let fail!: (e: unknown) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>((_, reject) => (fail = reject))),
    );
    render(<ScorePicker omrUrl="http://omr.test" />);
    scan();
    await screen.findByRole('status');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await act(async () => fail(new TypeError('Failed to fetch')));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('can scan again after Cancel', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(
        (_url: string, init: RequestInit) =>
          new Promise((_, reject) =>
            init.signal!.addEventListener('abort', () =>
              reject(new DOMException('aborted', 'AbortError')),
            ),
          ),
      )
      .mockResolvedValueOnce(new Response(mxlOf(fixture)));
    vi.stubGlobal('fetch', fetchMock);
    render(<ScorePicker omrUrl="http://omr.test" />);
    scan();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(scanInput()).toBeEnabled());
    scan();
    expect(await screen.findByRole('heading', { name: 'Two Parts' })).toBeInTheDocument();
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
  });
});
