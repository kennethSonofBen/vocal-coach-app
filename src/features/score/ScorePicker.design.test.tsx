import { fireEvent, render, screen, within } from '@testing-library/react';
import { strToU8, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fixture from '../../score/fixtures/two-parts.musicxml?raw';
import twoVoices from '../../../e2e/fixtures/two-voices.musicxml?raw';
import { createMemoryScanStore } from '../../score/scanStore.ts';
import { ScorePicker } from './ScorePicker.tsx';

const HERO = 'What are you singing today?';
const SCANNED =
  'Scanned score: notes, rhythms and lyrics may be wrong. Check them against the original.';
const REUSED =
  'Opened your saved scan of this file. To scan it again, remove it from Recent scans.';
const mxl = () => zipSync({ 'score.musicxml': strToU8(fixture) });
const png = () =>
  new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'page.png', { type: 'image/png' });
const scan = () =>
  fireEvent.change(screen.getByLabelText('Scan sheet music'), { target: { files: [png()] } });
const neverAnswers = () =>
  vi.fn(
    (_url: string, init: RequestInit) =>
      new Promise((_, reject) =>
        init.signal!.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError')),
        ),
      ),
  );

afterEach(() => vi.unstubAllGlobals());

describe('VC-021: score picker design', () => {
  it('shows the hero and two open cards before a score is loaded', () => {
    render(<ScorePicker scanStore={null} />);
    expect(screen.getByRole('heading', { level: 2, name: HERO })).toBeInTheDocument();
    expect(
      screen.getByText(
        'Open a MusicXML score or scan a page of sheet music, then choose the part you sing.',
      ),
    ).toBeInTheDocument();
    const cards = document.querySelectorAll('.open-cards > .open-card');
    expect(cards).toHaveLength(2);
    expect(document.querySelector('.open-cards')).not.toHaveClass('open-cards--compact');
    for (const card of cards) {
      expect(card.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    }
  });

  it.each(['Open score', 'Scan sheet music'])(
    '"%s": the description sits outside the label and describes the input',
    (name) => {
      render(<ScorePicker scanStore={null} omrUrl="http://omr.test" />);
      const input = screen.getByLabelText(name);
      const id = input.getAttribute('aria-describedby')!;
      const description = document.getElementById(id)!;
      expect(description).toHaveClass('open-card__desc');
      expect(description.closest('label')).toBeNull();
      expect(description.closest('.open-card')).toBe(input.closest('.open-card'));
      expect(input.closest('label')).toHaveTextContent(new RegExp(`^${name}$`));
    },
  );

  it('after loading: no hero, compact cards, part cards in a part grid', async () => {
    render(<ScorePicker scanStore={null} />);
    fireEvent.change(screen.getByLabelText('Open score'), {
      target: { files: [new File([fixture], 'two-parts.musicxml')] },
    });
    await screen.findByRole('heading', { name: 'Two Parts' });
    expect(screen.queryByRole('heading', { name: HERO })).not.toBeInTheDocument();
    expect(document.querySelector('.open-cards')).toHaveClass('open-cards--compact');
    const tenor = screen.getByRole('radio', { name: /^Tenor/ });
    expect(tenor.closest('label')).toHaveClass('part-card');
    expect(tenor.closest('fieldset')).toHaveClass('part-grid');
  });

  it('the error is an alert with the alert class', async () => {
    render(<ScorePicker scanStore={null} />);
    fireEvent.change(screen.getByLabelText('Open score'), {
      target: { files: [new File(['not xml'], 'x.txt')] },
    });
    expect(await screen.findByRole('alert')).toHaveClass('alert');
  });

  it('while scanning: status and Cancel sit in an info banner with a hidden indeterminate bar', async () => {
    vi.stubGlobal('fetch', neverAnswers());
    render(<ScorePicker scanStore={null} omrUrl="http://omr.test" />);
    scan();
    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent(/^Scanning… this can take a minute\.$/);
    const banner = status.closest('.banner')!;
    expect(banner).toHaveClass('banner', 'banner--info');
    expect(banner).toContainElement(screen.getByRole('button', { name: 'Cancel' }));
    expect(banner.querySelector('.indeterminate')).toHaveAttribute('aria-hidden', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await screen.findByLabelText('Open score');
  });

  it('a scan error is an alert with the alert class', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: 'No music was recognised in this file.' }), {
          status: 422,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    render(<ScorePicker scanStore={null} omrUrl="http://omr.test" />);
    scan();
    expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toHaveClass('alert');
  });

  it('scanned: warning banner for the notice, secondary Download .mxl, a recent-scans card grid', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(mxl())));
    render(<ScorePicker scanStore={createMemoryScanStore()} omrUrl="http://omr.test" />);
    scan();
    const download = await screen.findByRole(
      'button',
      { name: 'Download .mxl' },
      { timeout: 5000 },
    );
    expect(download).toHaveClass('btn', 'btn--secondary');
    expect(screen.getByText(SCANNED)).toHaveClass('banner', 'banner--warning');

    const open = await screen.findByRole('button', { name: 'Open page' });
    const grid = open.closest('ul')!;
    expect(grid).toHaveClass('recent-grid');
    const card = open.closest('li')!;
    expect(card).toHaveClass('card');
    expect(card).toHaveTextContent(/^page/);
    expect(card.querySelector('time')).toHaveClass('muted');
    expect(open).toHaveClass('btn--secondary');
    expect(within(card).getByRole('button', { name: 'Remove page' })).toBeInTheDocument();

    scan();
    expect(await screen.findByText(REUSED)).toHaveClass('banner', 'banner--warning');
  });

  it('voices are pill radios in .voice-pills', async () => {
    render(<ScorePicker scanStore={null} />);
    const twoStaves = twoVoices.replaceAll('<voice>2</voice>', '<voice>2</voice><staff>2</staff>');
    fireEvent.change(screen.getByLabelText('Open score'), {
      target: { files: [new File([twoStaves], 'two-staves.musicxml')] },
    });
    const voices = await screen.findByRole('group', { name: 'Voices' }, { timeout: 5000 });
    expect(voices).toHaveClass('voice-pills');
    expect(within(voices).getAllByRole('radio').length).toBeGreaterThan(1);
  });
});
