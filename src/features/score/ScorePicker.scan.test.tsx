import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { strToU8, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fixture from '../../score/fixtures/two-parts.musicxml?raw';
import { ScorePicker } from './ScorePicker.tsx';

const NOTICE =
  'Scanned score: notes, rhythms and lyrics may be wrong. Check them against the original.';
const mxl = () => zipSync({ 'score.musicxml': strToU8(fixture) });
const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'page.png');

const scan = () =>
  fireEvent.change(screen.getByLabelText('Scan sheet music'), { target: { files: [png()] } });
const open = (content: string, name: string) =>
  fireEvent.change(screen.getByLabelText('Open score'), {
    target: { files: [new File([content], name)] },
  });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Scan sheet music', () => {
  it('is disabled with a note when there is no OMR service', () => {
    render(<ScorePicker />);
    const input = screen.getByLabelText('Scan sheet music');
    expect(input).toHaveAttribute('accept', '.pdf,.png,.jpg,.jpeg');
    expect(input).toBeDisabled();
    expect(
      screen.getByText(
        'Scanning needs an OMR service (see omr-service/README.md). Meanwhile, convert your PDF or photo to .mxl with Audiveris or MuseScore and open it above.',
      ),
    ).toBeInTheDocument();
  });

  it('shows progress, disables both inputs, and Cancel aborts with no alert', async () => {
    let signal: AbortSignal | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        signal = init.signal ?? undefined;
        return new Promise((_, reject) =>
          signal!.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          ),
        );
      }),
    );
    render(<ScorePicker omrUrl="http://omr.test" />);
    expect(screen.getByLabelText('Scan sheet music')).toBeEnabled();
    scan();
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Scanning… this can take a minute.',
    );
    expect(screen.getByLabelText('Scan sheet music')).toBeDisabled();
    expect(screen.getByLabelText('Open score')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(signal?.aborted).toBe(true);
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Open score')).toBeEnabled();
  });

  it('loads the scanned score with a notice that an opened file clears', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(mxl())));
    const onClear = vi.fn();
    render(<ScorePicker omrUrl="http://omr.test" onClear={onClear} />);
    scan();
    expect(await screen.findByRole('heading', { name: 'Two Parts' })).toBeInTheDocument();
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    expect(onClear).toHaveBeenCalled();
    open(fixture, 'two-parts.musicxml');
    await waitFor(() => expect(screen.queryByText(NOTICE)).not.toBeInTheDocument());
  });

  it('a scan error shows an alert with the fallback hint and keeps the loaded score', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ error: 'No music was recognised in this file.' }, { status: 422 }),
        ),
    );
    render(<ScorePicker omrUrl="http://omr.test" />);
    open(fixture, 'two-parts.musicxml');
    await screen.findByRole('heading', { name: 'Two Parts' });
    scan();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No music was recognised in this file.');
    expect(alert).toHaveTextContent('Audiveris or MuseScore');
    expect(screen.getByRole('heading', { name: 'Two Parts' })).toBeInTheDocument();
  });

  it('a scanned file the loader rejects shows an alert with the fallback hint', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('not music')));
    render(<ScorePicker omrUrl="http://omr.test" />);
    scan();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('not a valid MusicXML file');
    expect(alert).toHaveTextContent('Audiveris or MuseScore');
  });
});
