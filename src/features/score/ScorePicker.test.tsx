import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App.tsx';
import fixture from '../../score/fixtures/two-parts.musicxml?raw';
import { FakeAudioContext } from '../../test/fakeAudioContext.ts';
import { ScorePicker } from './ScorePicker.tsx';

const choose = (content: string | Uint8Array, name: string) =>
  fireEvent.change(screen.getByLabelText('Open score'), {
    target: { files: [new File([content as BlobPart], name)] },
  });

const n = (step: string, octave: number) =>
  `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration></note>`;

/** Score with the given parts; each part is [id, name, notes XML]. */
const scoreXml = (title: string, parts: [string, string, string][]) =>
  `<score-partwise><work><work-title>${title}</work-title></work><part-list>${parts
    .map(([id, name]) => `<score-part id="${id}"><part-name>${name}</part-name></score-part>`)
    .join('')}</part-list>${parts
    .map(([id, , notes]) => `<part id="${id}"><measure number="1">${notes}</measure></part>`)
    .join('')}</score-partwise>`;

describe('AC UI: file input', () => {
  it('shows a file input labelled "Open score" accepting .musicxml,.xml,.mxl', () => {
    render(<ScorePicker />);
    const input = screen.getByLabelText('Open score');
    expect(input).toHaveAttribute('type', 'file');
    expect(input).toHaveAttribute('accept', '.musicxml,.xml,.mxl');
  });

  it('is shown on the App page', () => {
    render(<App />);
    expect(screen.getByLabelText('Open score')).toHaveAttribute('type', 'file');
  });
});

describe('AC UI: title heading and part radio buttons', () => {
  it('shows the title and one radio per part with name, note count and range', async () => {
    render(<ScorePicker />);
    choose(fixture, 'two-parts.musicxml');
    expect(await screen.findByRole('heading', { name: 'Two Parts' })).toBeInTheDocument();
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(2);
    expect(screen.getByRole('radio', { name: 'Soprano: 6 notes, F#4–G5' })).toBeEnabled();
    expect(screen.getByRole('radio', { name: 'Tenor: 5 notes, G3–E4' })).toBeEnabled();
  });

  it('uses the file name as heading when the score has no title', async () => {
    render(<ScorePicker />);
    const xml =
      '<score-partwise><part-list><score-part id="P1"><part-name>Solo</part-name></score-part></part-list></score-partwise>';
    choose(xml, 'Ave Verum.musicxml');
    expect(await screen.findByRole('heading', { name: 'Ave Verum' })).toBeInTheDocument();
  });

  it('a part with 0 notes shows "no notes" and its radio is disabled', async () => {
    render(<ScorePicker />);
    choose(
      scoreXml('S', [
        ['A', 'Alto', n('A', 3) + n('D', 5)],
        ['B', 'Bass', ''],
        ['T', 'Tenor', n('C', 3) + n('C', 4)],
      ]),
      's.xml',
    );
    expect(await screen.findByRole('radio', { name: 'Bass: no notes' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Alto: 2 notes, A3–D5' })).toBeEnabled();
  });

  it('loads an .mxl file', async () => {
    render(<ScorePicker />);
    const zip = zipSync({ 'score.musicxml': strToU8(fixture) });
    choose(zip, 'two-parts.mxl');
    expect(await screen.findByRole('radio', { name: /^Tenor/ })).toBeInTheDocument();
  });
});

describe('AC UI: automatic selection', () => {
  it('selects the only part with notes automatically and calls onSelect', async () => {
    const onSelect = vi.fn();
    render(<ScorePicker onSelect={onSelect} />);
    choose(
      scoreXml('Solo Song', [
        ['A', 'Solo', n('C', 4)],
        ['B', 'Empty', ''],
      ]),
      'x.xml',
    );
    expect(await screen.findByText('Selected part: Solo')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^Solo/ })).toBeChecked();
    expect(screen.queryByText('Pick your part')).not.toBeInTheDocument();
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ title: 'Solo Song' }), 'A');
  });

  it('with more than one part with notes, none is selected and "Pick your part" is shown', async () => {
    const onSelect = vi.fn();
    render(<ScorePicker onSelect={onSelect} />);
    choose(fixture, 'two-parts.musicxml');
    expect(await screen.findByText('Pick your part')).toBeInTheDocument();
    for (const radio of screen.getAllByRole('radio')) expect(radio).not.toBeChecked();
    expect(screen.queryByText(/Selected part:/)).not.toBeInTheDocument();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('a score where no part has notes selects nothing', async () => {
    render(<ScorePicker />);
    choose(scoreXml('Empty', [['A', 'A', '']]), 'x.xml');
    expect(await screen.findByRole('radio', { name: 'A: no notes' })).not.toBeChecked();
    expect(screen.queryByText(/Selected part:/)).not.toBeInTheDocument();
  });
});

describe('AC UI: choosing a part', () => {
  it('shows "Selected part: Tenor" and calls onSelect(score, partId)', async () => {
    const onSelect = vi.fn();
    render(<ScorePicker onSelect={onSelect} />);
    choose(fixture, 'two-parts.musicxml');
    fireEvent.click(await screen.findByRole('radio', { name: /^Tenor/ }));
    expect(screen.getByText('Selected part: Tenor')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^Tenor/ })).toBeChecked();
    expect(screen.queryByText('Pick your part')).not.toBeInTheDocument();
    expect(onSelect).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: 'Two Parts' }),
      'P2',
    );
    const [score] = onSelect.mock.lastCall!;
    expect(score.parts.map((p: { name: string }) => p.name)).toEqual(['Soprano', 'Tenor']);

    fireEvent.click(screen.getByRole('radio', { name: /^Soprano/ }));
    expect(screen.getByText('Selected part: Soprano')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^Tenor/ })).not.toBeChecked();
    expect(onSelect).toHaveBeenLastCalledWith(expect.anything(), 'P1');
  });
});

describe('AC UI: errors', () => {
  it('an invalid file shows the ScoreParseError message in role="alert"', async () => {
    render(<ScorePicker />);
    choose('just text', 'notes.txt');
    expect(await screen.findByRole('alert')).toHaveTextContent('not a valid MusicXML file');
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
  });

  it('shows the timewise and broken-mxl messages', async () => {
    render(<ScorePicker />);
    choose('<score-timewise/>', 'tw.xml');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'timewise MusicXML is not supported',
    );
    choose(new Uint8Array([0x50, 0x4b, 3, 4, 9, 9]), 'bad.mxl');
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('not a valid .mxl file'),
    );
  });

  it('keeps a loaded score (and its selection) shown after an invalid file', async () => {
    render(<ScorePicker />);
    choose(fixture, 'two-parts.musicxml');
    fireEvent.click(await screen.findByRole('radio', { name: /^Tenor/ }));
    choose('just text', 'notes.txt');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Two Parts' })).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(2);
  });

  it('loading a new valid file clears the alert and the old selection', async () => {
    const onSelect = vi.fn();
    render(<ScorePicker onSelect={onSelect} />);
    choose(fixture, 'two-parts.musicxml');
    fireEvent.click(await screen.findByRole('radio', { name: /^Tenor/ }));
    expect(screen.getByText('Selected part: Tenor')).toBeInTheDocument();
    choose('just text', 'notes.txt');
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    choose(
      scoreXml('Second', [
        ['P1', 'Soprano', n('C', 5)],
        ['P2', 'Tenor', n('C', 4)],
      ]),
      'second.xml',
    );
    expect(await screen.findByRole('heading', { name: 'Second' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(/Selected part:/)).not.toBeInTheDocument();
    expect(screen.getByText('Pick your part')).toBeInTheDocument();
    for (const radio of screen.getAllByRole('radio')) expect(radio).not.toBeChecked();
  });
});

describe('AC selection fix: onClear', () => {
  it('is called for a new valid file, not for a failed one', async () => {
    const onClear = vi.fn();
    render(<ScorePicker onClear={onClear} />);
    choose(fixture, 'two-parts.musicxml');
    await screen.findByRole('heading', { name: 'Two Parts' });
    expect(onClear).toHaveBeenCalledTimes(1);
    choose('just text', 'notes.txt');
    await screen.findByRole('alert');
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('is called before the automatic selection of a single-part score', async () => {
    const onClear = vi.fn();
    const onSelect = vi.fn();
    render(<ScorePicker onClear={onClear} onSelect={onSelect} />);
    choose(scoreXml('Solo', [['A', 'Solo', n('C', 4)]]), 'solo.xml');
    await screen.findByText('Selected part: Solo');
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onClear.mock.invocationCallOrder[0]).toBeLessThan(onSelect.mock.invocationCallOrder[0]);
  });

  it('App: pick Tenor, load another two-part score -> controls gone, no selection', async () => {
    render(<App />);
    choose(fixture, 'two-parts.musicxml');
    fireEvent.click(await screen.findByRole('radio', { name: /^Tenor/ }));
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    choose(
      scoreXml('Second', [
        ['P1', 'Soprano', n('C', 5)],
        ['P2', 'Tenor', n('C', 4)],
      ]),
      'second.xml',
    );
    expect(await screen.findByRole('heading', { name: 'Second' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Play' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Tempo')).not.toBeInTheDocument();
    // App has no selection: picking a part brings the controls back.
    fireEvent.click(screen.getByRole('radio', { name: /^Soprano/ }));
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
  });

  it('App: a file that fails to load keeps the old score and selection', async () => {
    render(<App />);
    choose(fixture, 'two-parts.musicxml');
    fireEvent.click(await screen.findByRole('radio', { name: /^Tenor/ }));
    choose('just text', 'notes.txt');
    await screen.findByRole('alert');
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^Tenor/ })).toBeChecked();
  });
});

describe('AC UI: when playback controls are shown in App', () => {
  it('no part selected: no playback controls', async () => {
    render(<App />);
    choose(fixture, 'two-parts.musicxml');
    await screen.findByText('Pick your part');
    expect(screen.queryByRole('button', { name: 'Play' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Tempo')).not.toBeInTheDocument();
  });

  it('a score with only empty parts shows no Play button', async () => {
    render(<App />);
    choose(
      scoreXml('Empty', [
        ['A', 'Alto', ''],
        ['B', 'Bass', ''],
      ]),
      'empty.xml',
    );
    expect(await screen.findByRole('radio', { name: 'Alto: no notes' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Bass: no notes' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Play' })).not.toBeInTheDocument();
  });

  it('a single-part score is selected automatically and shows Play', async () => {
    render(<App />);
    choose(scoreXml('Solo', [['A', 'Solo', n('C', 4)]]), 'solo.xml');
    expect(await screen.findByRole('button', { name: 'Play' })).toBeInTheDocument();
  });
});

describe('AC selection fix: changing part or score while playing stops the old playback', () => {
  let contexts: FakeAudioContext[] = [];
  class RecordingAudioContext extends FakeAudioContext {
    constructor() {
      super();
      contexts.push(this);
    }
  }
  beforeEach(() => {
    contexts = [];
    vi.stubGlobal('AudioContext', RecordingAudioContext);
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });
  afterEach(() => vi.unstubAllGlobals());

  /** Every oscillator is silenced now (stopped no later than the clock) and disconnected. */
  const expectSilent = (ctx: FakeAudioContext) => {
    expect(ctx.oscillators.length).toBeGreaterThan(0);
    for (const o of ctx.oscillators) {
      expect(o.stopTime).toBeLessThanOrEqual(ctx.currentTime);
      expect(o.disconnected).toBe(true);
    }
  };

  async function playTenor() {
    render(<App />);
    choose(fixture, 'two-parts.musicxml');
    fireEvent.click(await screen.findByRole('radio', { name: /^Tenor/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    const ctx = contexts[0];
    const tenor = ctx.noteOscillators().map((o) => o.frequency.value);
    expect(tenor.some((f) => Math.abs(f - 196) < 0.5)).toBe(true); // G3
    expect(tenor.some((f) => Math.abs(f - 392) < 0.5)).toBe(false); // G4, Soprano only
    ctx.advance(1);
    return ctx;
  }

  it('picking another part stops the old part and shows Play', async () => {
    const ctx = await playTenor();
    const old = [...ctx.oscillators];
    fireEvent.click(screen.getByRole('radio', { name: /^Soprano/ }));
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeDisabled();
    expect(ctx.oscillators).toEqual(old); // nothing new started
    expectSilent(ctx);
  });

  it('loading a new score stops the old playback', async () => {
    const ctx = await playTenor();
    choose(scoreXml('Solo', [['A', 'Solo', n('C', 4)]]), 'solo.xml');
    await screen.findByRole('heading', { name: 'Solo' });
    expectSilent(ctx);
  });
});
