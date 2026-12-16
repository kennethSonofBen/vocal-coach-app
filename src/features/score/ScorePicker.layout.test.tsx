// VC-033: structure behind the score picker's stable layout. jsdom has no layout, so these check
// what is rendered and when: the always-present status slot, one thing in it at a time, save
// before show (the score, its notices and the new Recent scans list arrive in one render), and
// Recent scans as the last element before a score is open. fetch is stubbed (no network).
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { strToU8, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fixture from '../../score/fixtures/two-parts.musicxml?raw';
import { createMemoryScanStore, type ScanStore } from '../../score/scanStore.ts';
import { ScorePicker } from './ScorePicker.tsx';

const NOTICE =
  'Scanned score: notes, rhythms and lyrics may be wrong. Check them against the original.';
const REUSED =
  'Opened your saved scan of this file. To scan it again, remove it from Recent scans.';
/** SHA-256 of the three bytes "abc" (FIPS 180-2 test vector). */
const SHA_ABC = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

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
const flush = (ms = 30) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const heading = () => screen.findByRole('heading', { name: 'Two Parts' }, { timeout: 5000 });

const slot = () => {
  const el = document.querySelector('.score-picker__status');
  expect(el).not.toBeNull();
  return el as HTMLElement;
};

/** The slot holds the banner (with its status) or the alert, never both. */
const expectOneThingInSlot = () => {
  const s = slot();
  expect(
    within(s).queryAllByRole('status').length + within(s).queryAllByRole('alert').length,
  ).toBeLessThanOrEqual(1);
};

/** fetch answering each call with the next of `answers` (a Response, an Error or 'hold'). */
const fetchAnswering = (...answers: (Response | Error | 'hold')[]) => {
  const fetchMock = vi.fn(() => {
    const answer = answers.shift();
    if (answer === 'hold') return new Promise<Response>(() => {});
    if (answer instanceof Error) return Promise.reject(answer);
    return Promise.resolve(answer ?? new Response(MXL));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

/** A memory store whose `put` waits until `release()` (or forever, if never called). */
const heldPutStore = () => {
  const inner = createMemoryScanStore();
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  const puts = { started: 0 };
  const store: ScanStore = {
    list: () => inner.list(),
    get: (id) => inner.get(id),
    put: (entry) => {
      puts.started++;
      return gate.then(() => inner.put(entry));
    },
    remove: (id) => inner.remove(id),
  };
  return { store, release: () => release(), puts };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('VC-033: the status slot', () => {
  it.each([
    ['with', 'http://omr.test'],
    ['without', undefined],
  ])('is rendered and empty before a score %s omrUrl, and after one is loaded', async (_, url) => {
    render(<ScorePicker omrUrl={url} scanStore={null} />);
    expect(slot()).toBeEmptyDOMElement();
    expect(slot()).not.toHaveAttribute('role');
    expect(slot()).not.toHaveAttribute('aria-live');
    openScore(fixture, 'two-parts.musicxml');
    await heading();
    expect(slot()).toBeEmptyDOMElement();
  });

  it('holds the scanning banner while scanning, then the alert after a failure', async () => {
    fetchAnswering(Response.json({ error: 'Scanning took too long.' }, { status: 504 }));
    render(<ScorePicker omrUrl="http://omr.test" scanStore={null} />);
    scan();
    const status = within(slot()).getByRole('status');
    expect(status.closest('.banner')).toHaveClass('banner', 'banner--info');
    expect(slot()).toContainElement(status.closest('.banner') as HTMLElement);
    expectOneThingInSlot();
    const alert = await within(slot()).findByRole('alert');
    expect(alert).toHaveTextContent('Scanning took too long.');
    expect(within(slot()).queryByRole('status')).not.toBeInTheDocument();
    expectOneThingInSlot();
  });

  it('an alert from a failed scan is gone as soon as the next scan starts', async () => {
    fetchAnswering(new TypeError('Failed to fetch'), 'hold');
    render(<ScorePicker omrUrl="http://omr.test" scanStore={null} />);
    scan();
    await screen.findByRole('alert');
    scan();
    expect(within(slot()).getByRole('status')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('VC-033: save before show', () => {
  it('a new scan is shown only once saved, with its list entry, notice and Download', async () => {
    const fetchMock = fetchAnswering(new Response(MXL));
    const { store, release, puts } = heldPutStore();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    scan();
    await waitFor(() => expect(puts.started).toBe(1));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await flush();
    expect(screen.queryByRole('heading', { name: 'Two Parts' })).not.toBeInTheDocument();
    release();
    await heading();
    // Synchronously, in the first render that has the heading:
    const recent = screen.getByRole('region', { name: 'Recent scans' });
    expect(within(recent).getByRole('button', { name: 'Open page' })).toBeInTheDocument();
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download .mxl' })).toBeInTheDocument();
  });

  it('with a put that never resolves, the score is shown after 500 ms and nothing is listed', async () => {
    fetchAnswering(new Response(MXL));
    const { store, puts } = heldPutStore();
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    scan();
    await waitFor(() => expect(puts.started).toBe(1));
    await flush(100);
    expect(screen.queryByRole('heading', { name: 'Two Parts' })).not.toBeInTheDocument();
    await heading();
    expect(screen.queryByRole('region', { name: 'Recent scans' })).not.toBeInTheDocument();
    expect(screen.queryByText('Recent scans')).not.toBeInTheDocument();
  });

  it('reuse: the reuse notice is there in the first render that has the heading', async () => {
    const fetchMock = fetchAnswering();
    const store = createMemoryScanStore();
    await store.put({ id: SHA_ABC, name: 'page', savedAt: 1, bytes: MXL.slice().buffer });
    render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    await screen.findByRole('region', { name: 'Recent scans' });
    scan();
    await heading();
    expect(screen.getByText(REUSED)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('VC-033: order', () => {
  it('with no score open, Recent scans is the last child, after the status slot', async () => {
    const store = createMemoryScanStore();
    await store.put({ id: 'a', name: 'page', savedAt: 1, bytes: MXL.slice().buffer });
    const { container } = render(<ScorePicker omrUrl="http://omr.test" scanStore={store} />);
    const recent = await screen.findByRole('region', { name: 'Recent scans' });
    const picker = container.querySelector('.score-picker')!;
    expect(picker.lastElementChild).toBe(recent);
    expect(slot().compareDocumentPosition(recent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
