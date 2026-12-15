import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App.tsx';
import satb from '../../../e2e/fixtures/satb-two-staves.musicxml?raw';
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
    // VC-017: Tenor has two voices, so the Voices radios are shown too; count the part radios.
    const parts = screen.getByRole('group', { name: 'Parts' });
    expect(within(parts).getAllByRole('radio')).toHaveLength(2);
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
    // VC-012: the Tenor plays in the voice tone, the Soprano as triangle accompaniment.
    const tenor = ctx
      .noteOscillators()
      .filter((o) => o.type === 'sawtooth')
      .map((o) => o.frequency.value);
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

describe('VC-017: voices within a part', () => {
  // VC-019: each voice on its own staff (piano style), so the part doesn't split.
  const v = (step: string, octave: number, voice: string) =>
    `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration><voice>${voice}</voice><staff>${voice}</staff></note>`;
  const choirXml = scoreXml('Choir Piece', [
    [
      'C',
      'Choir',
      `${v('C', 5, '1')}${v('D', 5, '1')}<backup><duration>2</duration></backup>${v('A', 4, '2')}${v('B', 4, '2')}`,
    ],
    ['S', 'Solo', `${n('E', 4)}`],
  ]);

  it('shows the Voices radios for a two-voice part and reports the picked voice', async () => {
    const onSelect = vi.fn();
    render(<ScorePicker onSelect={onSelect} />);
    choose(choirXml, 'choir.musicxml');
    fireEvent.click(await screen.findByRole('radio', { name: /^Choir/ }));
    const voices = screen.getByRole('group', { name: 'Voices' });
    expect(
      within(voices)
        .getAllByRole('radio')
        .map((r) => r.closest('label')?.textContent),
    ).toEqual(['All voices', 'Voice 1 (upper): 2 notes, C5–D5', 'Voice 2 (lower): 2 notes, A4–B4']);
    expect(screen.getByRole('radio', { name: 'All voices' })).toBeChecked();
    expect(onSelect.mock.lastCall?.slice(1)).toEqual(['C']);

    fireEvent.click(screen.getByRole('radio', { name: /^Voice 2 \(lower\)/ }));
    expect(onSelect).toHaveBeenLastCalledWith(expect.anything(), 'C', '2');
    expect(screen.getByText('Selected part: Choir, voice 2')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: 'All voices' }));
    expect(onSelect.mock.lastCall?.[2]).toBeUndefined();
    expect(screen.getByText('Selected part: Choir')).toBeInTheDocument();
  });

  it('has no Voices group for a single-voice part', async () => {
    render(<ScorePicker />);
    choose(choirXml, 'choir.musicxml');
    fireEvent.click(await screen.findByRole('radio', { name: /^Solo/ }));
    expect(screen.queryByRole('group', { name: 'Voices' })).not.toBeInTheDocument();
  });

  it('resets to All voices on another part or a new file', async () => {
    const onSelect = vi.fn();
    render(<ScorePicker onSelect={onSelect} />);
    choose(choirXml, 'choir.musicxml');
    fireEvent.click(await screen.findByRole('radio', { name: /^Choir/ }));
    fireEvent.click(screen.getByRole('radio', { name: /^Voice 2/ }));
    fireEvent.click(screen.getByRole('radio', { name: /^Solo/ }));
    expect(onSelect.mock.lastCall?.slice(1)).toEqual(['S']);
    fireEvent.click(screen.getByRole('radio', { name: /^Choir/ }));
    expect(screen.getByRole('radio', { name: 'All voices' })).toBeChecked();

    fireEvent.click(screen.getByRole('radio', { name: /^Voice 2/ }));
    choose(choirXml, 'again.musicxml');
    await waitFor(() => expect(screen.queryByText(/^Selected part/)).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('radio', { name: /^Choir/ }));
    expect(screen.getByRole('radio', { name: 'All voices' })).toBeChecked();
    expect(screen.getByText('Selected part: Choir')).toBeInTheDocument();
  });
});

describe('VC-017 AC picker: extra cases', () => {
  // VC-019: each voice on its own staff (piano style), so the part doesn't split.
  const v = (step: string, octave: number, voice: string) =>
    `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration><voice>${voice}</voice><staff>${voice}</staff></note>`;
  const twoVoiceSolo = scoreXml('Duet', [
    ['C', 'Choir', `${v('C', 5, '1')}<backup><duration>1</duration></backup>${v('A', 4, '2')}`],
  ]);

  it('an auto-selected single-voice part has no Voices group', async () => {
    render(<ScorePicker />);
    choose(scoreXml('Solo', [['S', 'Solo', n('E', 4) + n('F', 4)]]), 'solo.musicxml');
    expect(await screen.findByText('Selected part: Solo')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Voices' })).not.toBeInTheDocument();
  });

  it('an auto-selected two-voice part shows Voices below Parts, All voices checked', async () => {
    const onSelect = vi.fn();
    render(<ScorePicker onSelect={onSelect} />);
    choose(twoVoiceSolo, 'duet.musicxml');
    const voices = await screen.findByRole('group', { name: 'Voices' });
    const parts = screen.getByRole('group', { name: 'Parts' });
    expect(parts.compareDocumentPosition(voices) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(voices).getByRole('radio', { name: 'All voices' })).toBeChecked();
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.lastCall?.[1]).toBe('C');
    expect(onSelect.mock.lastCall?.[2]).toBeUndefined();
    expect(screen.getByText('Selected part: Choir')).toBeInTheDocument();
  });

  it('picking Voice 1 passes "1" and the same score object', async () => {
    const onSelect = vi.fn();
    render(<ScorePicker onSelect={onSelect} />);
    choose(twoVoiceSolo, 'duet.musicxml');
    fireEvent.click(await screen.findByRole('radio', { name: 'Voice 1 (upper): 1 note, C5–C5' }));
    const [first] = onSelect.mock.calls[0];
    expect(onSelect).toHaveBeenLastCalledWith(first, 'C', '1');
    expect(screen.getByText('Selected part: Choir, voice 1')).toBeInTheDocument();
  });

  it('loading a new file while a voice is picked resets to All voices (auto-selected part)', async () => {
    const onSelect = vi.fn();
    render(<ScorePicker onSelect={onSelect} />);
    choose(twoVoiceSolo, 'duet.musicxml');
    fireEvent.click(await screen.findByRole('radio', { name: /^Voice 2/ }));
    expect(onSelect.mock.lastCall?.[2]).toBe('2');
    choose(twoVoiceSolo, 'duet-again.musicxml');
    await waitFor(() => expect(onSelect.mock.lastCall?.[2]).toBeUndefined());
    expect(screen.getByRole('radio', { name: 'All voices' })).toBeChecked();
    expect(screen.getByText('Selected part: Choir')).toBeInTheDocument();
  });
});

describe('VC-018: repeats are expanded for onSelect', () => {
  it('passes the performed score, but labels show written counts', async () => {
    const onSelect = vi.fn();
    render(<ScorePicker onSelect={onSelect} />);
    const bar = `<barline location="left"><repeat direction="forward"/></barline>${n('A', 4).repeat(4)}<barline location="right"><repeat direction="backward"/></barline>`;
    choose(scoreXml('Rep', [['P1', 'Solo', bar]]), 'rep.musicxml');
    expect(
      await screen.findByRole('radio', { name: 'Solo: 4 notes, A4–A4' }, { timeout: 5000 }),
    ).toBeInTheDocument();
    await waitFor(() => expect(onSelect).toHaveBeenCalled(), { timeout: 5000 });
    const [selected] = onSelect.mock.calls[0];
    expect(selected.parts[0].notes).toHaveLength(8);
    expect(selected.measures.map((m: { number: string }) => m.number)).toEqual(['1', '1']);
  });
});

describe('VC-019: two-voice staves are split into parts', () => {
  /** A note with an explicit voice on staff 1 (the default). */
  const sv = (step: string, octave: number, voice: string) =>
    `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration><voice>${voice}</voice></note>`;
  const backup = (d: number) => `<backup><duration>${d}</duration></backup>`;

  it('lists the SATB fixture as Soprano, Alto, Tenor, Bass with counts and ranges', async () => {
    const onSelect = vi.fn();
    render(<ScorePicker onSelect={onSelect} />);
    choose(satb, 'satb-two-staves.musicxml');
    const parts = await screen.findByRole('group', { name: 'Parts' }, { timeout: 5000 });
    expect(
      within(parts)
        .getAllByRole('radio')
        .map((r) => r.closest('label')?.textContent),
    ).toEqual([
      'Soprano: 8 notes, C5–C5',
      'Alto: 7 notes, A4–A4',
      'Tenor: 8 notes, E3–E3',
      'Bass: 8 notes, C3–C3',
    ]);
    // Four parts: nothing is auto-selected.
    expect(screen.getByText('Pick your part')).toBeInTheDocument();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('picking Alto passes its split id and notes to onSelect, with no Voices group', async () => {
    const onSelect = vi.fn();
    render(<ScorePicker onSelect={onSelect} />);
    choose(satb, 'satb-two-staves.musicxml');
    fireEvent.click(await screen.findByRole('radio', { name: /^Alto/ }, { timeout: 5000 }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    const [selected, partId, voice] = onSelect.mock.lastCall!;
    expect(partId).toBe('P1~2');
    expect(voice).toBeUndefined();
    const alto = selected.parts.find((p: { id: string }) => p.id === partId);
    expect(alto.name).toBe('Alto');
    expect(alto.notes.map((x: { midi: number }) => x.midi)).toEqual(Array(7).fill(69));
    expect(selected.parts.map((p: { id: string }) => p.id)).toEqual([
      'P1~1',
      'P1~2',
      'P2~1',
      'P2~2',
    ]);
    expect(screen.queryByRole('group', { name: 'Voices' })).not.toBeInTheDocument();
    expect(screen.getByText('Selected part: Alto')).toBeInTheDocument();
  });

  it.each(['Soprano', 'Tenor', 'Bass'])('picking %s shows no Voices group', async (name) => {
    render(<ScorePicker />);
    choose(satb, 'satb-two-staves.musicxml');
    fireEvent.click(
      await screen.findByRole('radio', { name: new RegExp(`^${name}:`) }, { timeout: 5000 }),
    );
    expect(screen.queryByRole('group', { name: 'Voices' })).not.toBeInTheDocument();
  });

  it('the split happens before unrolling: a repeated SATB bar keeps the split ids', async () => {
    const onSelect = vi.fn();
    render(<ScorePicker onSelect={onSelect} />);
    const fwd = '<barline location="left"><repeat direction="forward"/></barline>';
    const bwd = '<barline location="right"><repeat direction="backward"/></barline>';
    const bar = `${fwd}${sv('C', 5, '1')}${sv('C', 5, '1')}${backup(2)}${sv('A', 4, '2')}${sv('A', 4, '2')}${bwd}`;
    choose(scoreXml('Rep', [['P1', 'Choir', bar]]), 'rep.musicxml');
    // Labels show written counts.
    fireEvent.click(
      await screen.findByRole(
        'radio',
        { name: 'Choir (lower): 2 notes, A4–A4' },
        { timeout: 5000 },
      ),
    );
    expect(
      screen.getByRole('radio', { name: 'Choir (upper): 2 notes, C5–C5' }),
    ).toBeInTheDocument();
    const [selected, partId] = onSelect.mock.lastCall!;
    expect(partId).toBe('P1~2');
    // onSelect gets the performed score: the repeat is played twice.
    const lower = selected.parts.find((p: { id: string }) => p.id === 'P1~2');
    expect(lower.notes).toHaveLength(4);
  });

  it('a one-part score with two splittable voices shows 2 parts and is not auto-selected', async () => {
    const onSelect = vi.fn();
    render(<ScorePicker onSelect={onSelect} />);
    choose(
      scoreXml('Duet', [['C', 'Choir', `${sv('C', 5, '1')}${backup(1)}${sv('A', 4, '2')}`]]),
      'duet.musicxml',
    );
    const parts = await screen.findByRole('group', { name: 'Parts' }, { timeout: 5000 });
    expect(
      within(parts)
        .getAllByRole('radio')
        .map((r) => r.closest('label')?.textContent),
    ).toEqual(['Choir (upper): 1 note, C5–C5', 'Choir (lower): 1 note, A4–A4']);
    expect(
      within(parts)
        .getAllByRole('radio')
        .some((r) => (r as HTMLInputElement).checked),
    ).toBe(false);
    expect(screen.getByText('Pick your part')).toBeInTheDocument();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('a one-part score with one voice is still auto-selected', async () => {
    const onSelect = vi.fn();
    render(<ScorePicker onSelect={onSelect} />);
    choose(scoreXml('Solo', [['S', 'Voice', sv('E', 4, '1') + sv('F', 4, '1')]]), 'solo.xml');
    expect(await screen.findByText('Selected part: Voice')).toBeInTheDocument();
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.lastCall?.[1]).toBe('S');
  });

  it('the Voices fieldset still appears for a three-voice part and works as before', async () => {
    const onSelect = vi.fn();
    render(<ScorePicker onSelect={onSelect} />);
    choose(
      scoreXml('Trio', [
        [
          'C',
          'Choir',
          `${sv('C', 5, '1')}${backup(1)}${sv('A', 4, '2')}${backup(1)}${sv('F', 4, '3')}`,
        ],
      ]),
      'trio.musicxml',
    );
    // One part that doesn't split: auto-selected, with the voice picker.
    const voices = await screen.findByRole('group', { name: 'Voices' }, { timeout: 5000 });
    expect(screen.getAllByRole('radio', { name: /^Choir/ })).toHaveLength(1);
    expect(
      within(voices)
        .getAllByRole('radio')
        .map((r) => r.closest('label')?.textContent),
    ).toEqual([
      'All voices',
      'Voice 1 (upper): 1 note, C5–C5',
      'Voice 2: 1 note, A4–A4',
      'Voice 3 (lower): 1 note, F4–F4',
    ]);
    fireEvent.click(within(voices).getByRole('radio', { name: /^Voice 3/ }));
    expect(onSelect).toHaveBeenLastCalledWith(expect.anything(), 'C', '3');
    expect(screen.getByText('Selected part: Choir, voice 3')).toBeInTheDocument();
  });

  it('the Voices fieldset still appears for an uneven part (stray second voice)', async () => {
    const onSelect = vi.fn();
    render(<ScorePicker onSelect={onSelect} />);
    // 4 notes in voice 1, 1 in voice 2: exactly 20%, so the part stays whole.
    const notes = `${sv('C', 5, '1').repeat(4)}${backup(4)}${sv('A', 4, '2')}`;
    choose(scoreXml('Stray', [['C', 'Choir', notes]]), 'stray.musicxml');
    const voices = await screen.findByRole('group', { name: 'Voices' }, { timeout: 5000 });
    expect(screen.getByRole('radio', { name: 'Choir: 5 notes, A4–C5' })).toBeChecked();
    fireEvent.click(within(voices).getByRole('radio', { name: /^Voice 2 \(lower\)/ }));
    expect(onSelect).toHaveBeenLastCalledWith(expect.anything(), 'C', '2');
    fireEvent.click(within(voices).getByRole('radio', { name: 'All voices' }));
    expect(onSelect.mock.lastCall?.[2]).toBeUndefined();
  });
});
