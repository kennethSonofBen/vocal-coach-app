// VC-041: the lyric editor dialog on two-parts.musicxml (P1 "Soprano" voice 1 has lyrics; P2
// "Tenor" has voices 1 and 2 and none).
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import fixture from '../../score/fixtures/two-parts.musicxml?raw';
import { isZip } from '../../score/loadScoreFile.ts';
import { readMusicXmlFile, writeMusicXmlFile } from '../../score/musicXmlFile.ts';
import { parseMusicXml } from '../../score/parseMusicXml.ts';
import { LyricEditor } from './LyricEditor.tsx';

const SOPRANO_FIELDS = [
  ['Bar 0, note 1, G4', 'Hal-'],
  ['Bar 1, note 1, C5', 'le-'],
  ['Bar 1, note 2, E5', 'lu'],
  ['Bar 1, note 3, G5', 'ja'],
  ['Bar 2, note 1, F♯4', ''],
];

const setup = (bytes: Uint8Array = strToU8(fixture)) => {
  const onSave = vi.fn<(bytes: Uint8Array) => void>();
  const onClose = vi.fn();
  render(<LyricEditor title="Two Parts" bytes={bytes} onSave={onSave} onClose={onClose} />);
  return { onSave, onClose };
};

const dialog = () => screen.getByRole('dialog', { name: 'Edit lyrics: Two Parts' });
const fields = () =>
  within(dialog())
    .queryAllByRole('textbox')
    .map((f) => [f.getAttribute('aria-label'), (f as HTMLInputElement).value]);
const field = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement;
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const options = (name: string) =>
  within(screen.getByRole('combobox', { name }))
    .getAllByRole('option')
    .map((o) => o.textContent);
const pick = (name: string, label: string) => {
  const select = screen.getByRole('combobox', { name }) as HTMLSelectElement;
  const option = Array.from(select.options).find((o) => o.textContent === label)!;
  fireEvent.change(select, { target: { value: option.value } });
};
const escape = () => fireEvent.keyDown(document.activeElement ?? dialog(), { key: 'Escape' });
/** The score parsed from saved plain MusicXML bytes. */
const savedScore = (bytes: Uint8Array) => parseMusicXml(strFromU8(bytes));
const lyricsOf = (bytes: Uint8Array, partIndex = 0) =>
  savedScore(bytes)
    .parts[partIndex].notes.filter((n) => !n.chord)
    .map((n) => n.lyrics.map((l) => `${l.verse}:${l.text}:${l.syllabic ?? ''}`).join(' '));

describe('LyricEditor: opening', () => {
  it('is a modal dialog named after the score, laid over the page', () => {
    setup();
    expect(dialog()).toHaveAttribute('aria-modal', 'true');
    expect(dialog().parentElement).toHaveClass('dialog-backdrop');
  });

  it('moves focus to the first lyric field', () => {
    setup();
    expect(document.activeElement).toBe(field('Bar 0, note 1, G4'));
  });

  it('defaults to the first part with a lyric, its only voice (no Voice select) and verse 1', () => {
    setup();
    expect(options('Part')).toEqual(['Soprano', 'Tenor']);
    expect(screen.getByRole('combobox', { name: 'Part' })).toHaveDisplayValue('Soprano');
    expect(screen.queryByRole('combobox', { name: 'Voice' })).not.toBeInTheDocument();
    expect(options('Verse')).toEqual(['1']);
  });

  it('shows one group per bar and one field per slot, with the verse’s lyrics', () => {
    setup();
    expect(
      within(dialog())
        .getAllByRole('group')
        .map((g) => [
          g.querySelector('legend')?.textContent,
          within(g).getAllByRole('textbox').length,
        ]),
    ).toEqual([
      ['Bar 0', 1],
      ['Bar 1', 3],
      ['Bar 2', 1],
    ]);
    expect(fields()).toEqual(SOPRANO_FIELDS);
  });

  it('shows a Voice select for a part with two voices with notes', () => {
    setup();
    pick('Part', 'Tenor');
    expect(options('Voice')).toEqual(['1', '2']);
    expect(screen.getByRole('combobox', { name: 'Voice' })).toHaveDisplayValue('1');
    expect(fields()).toEqual([
      ['Bar 0, note 1, G4', ''],
      ['Bar 1, note 1, C5', ''],
      ['Bar 1, note 2, E5', ''],
      ['Bar 2, note 1, D5', ''],
    ]);
    pick('Voice', '2');
    expect(fields()).toEqual([['Bar 1, note 1, A4', '']]);
  });

  it('defaults to the voice with the most lyrics, and lists its verses numerically', () => {
    const xml = fixture
      .replace(
        '<type>whole</type>\n        <stem>down</stem>',
        '<type>whole</type>\n        <stem>down</stem><lyric number="10"><text>ten</text></lyric><lyric number="2"><text>two</text></lyric>',
      )
      .replace(/<lyric number="1">.*?<\/lyric>/g, '');
    setup(strToU8(xml));
    expect(screen.getByRole('combobox', { name: 'Part' })).toHaveDisplayValue('Tenor');
    expect(screen.getByRole('combobox', { name: 'Voice' })).toHaveDisplayValue('2');
    expect(options('Verse')).toEqual(['2', '10']);
    expect(fields()).toEqual([['Bar 1, note 1, A4', 'two']]);
    pick('Verse', '10');
    expect(fields()).toEqual([['Bar 1, note 1, A4', 'ten']]);
  });

  it('says when the score cannot be read, offering only Close', () => {
    const { onClose } = setup(strToU8('<not xml'));
    expect(within(dialog()).getByRole('alert')).toHaveTextContent('could not be read');
    expect(screen.queryByRole('button', { name: 'Save lyrics' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close without saving' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('LyricEditor: saving and closing', () => {
  it('Save lyrics writes the changed fields and hands over the file', () => {
    const { onSave, onClose } = setup();
    type('Bar 1, note 1, C5', 'le');
    fireEvent.click(screen.getByRole('button', { name: 'Save lyrics' }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    const bytes = onSave.mock.calls[0][0];
    expect(isZip(bytes)).toBe(false);
    expect(lyricsOf(bytes)).toEqual(['1:Hal:begin', '1:le:end', '1:lu:single', '1:ja:single', '']);
  });

  it('keeps edits across part, voice and verse switches and saves them all', () => {
    const { onSave } = setup();
    type('Bar 1, note 3, G5', 'jah');
    pick('Part', 'Tenor');
    type('Bar 2, note 1, D5', 'men');
    pick('Voice', '2');
    type('Bar 1, note 1, A4', 'oo');
    pick('Voice', '1');
    expect(field('Bar 2, note 1, D5').value).toBe('men');
    pick('Part', 'Soprano');
    expect(field('Bar 1, note 3, G5').value).toBe('jah');
    fireEvent.click(screen.getByRole('button', { name: 'Save lyrics' }));
    const bytes = onSave.mock.calls[0][0];
    expect(lyricsOf(bytes, 0)[3]).toBe('1:jah:single');
    const tenor = savedScore(bytes).parts[1].notes;
    expect(tenor.find((n) => n.voice === '1' && n.lyrics.length > 0)?.lyrics).toEqual([
      { verse: '1', text: 'men', syllabic: 'single' },
    ]);
    expect(tenor.find((n) => n.voice === '2')?.lyrics).toEqual([
      { verse: '1', text: 'oo', syllabic: 'single' },
    ]);
  });

  it('saves a zip scan as a zip with its other entries', () => {
    const { onSave } = setup(
      zipSync({
        'META-INF/container.xml': strToU8('<container/>'),
        'score.musicxml': strToU8(fixture),
      }),
    );
    type('Bar 1, note 3, G5', 'jah');
    fireEvent.click(screen.getByRole('button', { name: 'Save lyrics' }));
    const files = unzipSync(onSave.mock.calls[0][0]);
    expect(Object.keys(files)).toEqual(['META-INF/container.xml', 'score.musicxml']);
    expect(strFromU8(files['score.musicxml'])).toContain('<text>jah</text>');
  });

  it('Close without saving closes and saves nothing, even with changes', () => {
    const { onSave, onClose } = setup();
    type('Bar 1, note 3, G5', 'jah');
    fireEvent.click(screen.getByRole('button', { name: 'Close without saving' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('Escape closes when nothing changed', () => {
    const { onSave, onClose } = setup();
    escape();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('Escape does nothing with changes, and closes again once they are typed back', () => {
    const { onClose } = setup();
    type('Bar 1, note 3, G5', 'jah');
    escape();
    expect(onClose).not.toHaveBeenCalled();
    expect(dialog()).toBeInTheDocument();
    type('Bar 1, note 3, G5', 'ja');
    escape();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('counts an edit in another part as a change for Escape', () => {
    const { onClose } = setup();
    type('Bar 1, note 3, G5', 'jah');
    pick('Part', 'Tenor');
    escape();
    expect(onClose).not.toHaveBeenCalled();
  });
});

// VC-042: the move bar.
const fromLine = () => dialog().querySelector('.lyric-editor__from')?.textContent;
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const isSelected = (name: string) =>
  field(name).closest('.lyric-field')!.classList.contains('lyric-field--selected');
const selectedFields = () =>
  Array.from(dialog().querySelectorAll('.lyric-field--selected input')).map((i) =>
    i.getAttribute('aria-label'),
  );
/** Focuses a lyric field (selecting it). */
const select = (name: string) => act(() => field(name).focus());
/** Focuses and clicks a button, as a pointer click does in Chromium. */
const click = (name: string) => {
  act(() => button(name).focus());
  fireEvent.click(button(name));
};

describe('LyricEditor: moving syllables', () => {
  it('on opening: the first field is selected, Move earlier disabled, Move later enabled', () => {
    setup();
    expect(fromLine()).toBe('From Bar 0, note 1, G4');
    expect(selectedFields()).toEqual(['Bar 0, note 1, G4']);
    expect(button('Move earlier')).toBeDisabled();
    expect(button('Move later')).toBeEnabled();
    expect(button('Move earlier')).toHaveClass('btn', 'btn--secondary');
    // The bar adds no group and no textbox.
    expect(within(dialog()).getAllByRole('group')).toHaveLength(3);
    expect(fields()).toEqual(SOPRANO_FIELDS);
  });

  it('focusing a field selects it', () => {
    setup();
    select('Bar 2, note 1, F♯4');
    expect(fromLine()).toBe('From Bar 2, note 1, F♯4');
    expect(selectedFields()).toEqual(['Bar 2, note 1, F♯4']);
    expect(button('Move earlier')).toBeDisabled();
    expect(button('Move later')).toBeDisabled();
  });

  it('Move later shifts the fields and the selection follows; focus moves to the field when disabled', () => {
    setup();
    select('Bar 1, note 1, C5');
    click('Move later');
    expect(fields()).toEqual([
      ['Bar 0, note 1, G4', 'Hal-'],
      ['Bar 1, note 1, C5', ''],
      ['Bar 1, note 2, E5', 'le-'],
      ['Bar 1, note 3, G5', 'lu'],
      ['Bar 2, note 1, F♯4', 'ja'],
    ]);
    expect(fromLine()).toBe('From Bar 1, note 2, E5');
    expect(isSelected('Bar 1, note 2, E5')).toBe(true);
    expect(button('Move later')).toBeDisabled();
    expect(button('Move earlier')).toBeEnabled();
    expect(document.activeElement).toBe(field('Bar 1, note 2, E5'));
  });

  it('focus stays on the clicked button while it stays enabled', () => {
    setup();
    click('Move later');
    expect(fields().map(([, v]) => v)).toEqual(['', 'Hal-', 'le-', 'lu', 'ja']);
    expect(fromLine()).toBe('From Bar 1, note 1, C5');
    click('Move earlier');
    expect(fields()).toEqual(SOPRANO_FIELDS);
    expect(fromLine()).toBe('From Bar 0, note 1, G4');
    // Earlier from G4 is not possible: focus goes to the selected field.
    expect(button('Move earlier')).toBeDisabled();
    expect(document.activeElement).toBe(field('Bar 0, note 1, G4'));
  });

  it('keeps focus on either button while it stays enabled', () => {
    setup();
    type('Bar 1, note 3, G5', '');
    select('Bar 1, note 1, C5');
    click('Move later');
    expect(fields().map(([, v]) => v)).toEqual(['Hal-', '', 'le-', 'lu', '']);
    expect(document.activeElement).toBe(button('Move later'));
    click('Move later');
    expect(fields().map(([, v]) => v)).toEqual(['Hal-', '', '', 'le-', 'lu']);
    expect(fromLine()).toBe('From Bar 1, note 3, G5');
    expect(document.activeElement).toBe(field('Bar 1, note 3, G5'));
    click('Move earlier');
    expect(fields().map(([, v]) => v)).toEqual(['Hal-', '', 'le-', 'lu', '']);
    expect(fromLine()).toBe('From Bar 1, note 2, E5');
    expect(document.activeElement).toBe(button('Move earlier'));
    click('Move earlier');
    expect(fields().map(([, v]) => v)).toEqual(['Hal-', 'le-', 'lu', '', '']);
    expect(document.activeElement).toBe(field('Bar 1, note 1, C5'));
  });

  it('a Verse change keeps the selection; a Part change clears it', () => {
    const xml = fixture.replace(
      '<lyric number="1">',
      '<lyric number="2"><syllabic>single</syllabic><text>Two</text></lyric><lyric number="1">',
    );
    setup(strToU8(xml));
    select('Bar 1, note 1, C5');
    pick('Verse', '2');
    expect(fromLine()).toBe('From Bar 1, note 1, C5');
    expect(isSelected('Bar 1, note 1, C5')).toBe(true);
    pick('Part', 'Tenor');
    expect(fromLine()).toBe('Select a note to move from.');
    expect(selectedFields()).toEqual([]);
    expect(button('Move earlier')).toBeDisabled();
    expect(button('Move later')).toBeDisabled();
  });

  it('a Voice change clears the selection', () => {
    setup();
    pick('Part', 'Tenor');
    select('Bar 1, note 1, C5');
    expect(fromLine()).toBe('From Bar 1, note 1, C5');
    pick('Voice', '2');
    expect(fromLine()).toBe('Select a note to move from.');
  });

  it('Save after a move hands over the first worked example', () => {
    const { onSave } = setup();
    select('Bar 1, note 1, C5');
    click('Move later');
    fireEvent.click(screen.getByRole('button', { name: 'Save lyrics' }));
    expect(lyricsOf(onSave.mock.calls[0][0])).toEqual([
      '1:Hal:begin',
      '',
      '1:le:middle',
      '1:lu:end',
      '1:ja:single',
    ]);
  });

  it('moves are kept across Part switches', () => {
    const { onSave } = setup();
    select('Bar 1, note 1, C5');
    click('Move later');
    pick('Part', 'Tenor');
    pick('Part', 'Soprano');
    expect(fields().map(([, v]) => v)).toEqual(['Hal-', '', 'le-', 'lu', 'ja']);
    fireEvent.click(screen.getByRole('button', { name: 'Save lyrics' }));
    expect(lyricsOf(onSave.mock.calls[0][0])[4]).toBe('1:ja:single');
  });

  it('move and move back: Escape closes and Save writes nothing', () => {
    const { onSave, onClose } = setup();
    select('Bar 1, note 1, C5');
    click('Move later');
    escape();
    expect(onClose).not.toHaveBeenCalled();
    click('Move earlier');
    expect(fields()).toEqual(SOPRANO_FIELDS);
    fireEvent.click(screen.getByRole('button', { name: 'Save lyrics' }));
    const source = readMusicXmlFile(strToU8(fixture));
    expect(strFromU8(onSave.mock.calls[0][0])).toBe(
      strFromU8(writeMusicXmlFile(source, source.doc)),
    );
    escape();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('has no move bar when the score cannot be read', () => {
    setup(strToU8('<not xml'));
    expect(screen.queryByRole('button', { name: 'Move later' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Move earlier' })).not.toBeInTheDocument();
  });
});

describe('LyricEditor: stable layout (VC-050)', () => {
  const row = () => dialog().querySelector('.lyric-editor__selects')!;
  const labels = () =>
    Array.from(row().children).map((label) => label.firstChild?.textContent?.trim());
  const voiceSlot = () => row().querySelector<HTMLLabelElement>('.lyric-editor__voice')!;
  const voiceSelect = () => voiceSlot().querySelector('select')!;
  const expectHidden = () => {
    expect(voiceSlot()).toHaveStyle({ visibility: 'hidden' });
    expect(voiceSlot()).toHaveAttribute('aria-hidden', 'true');
    expect(voiceSelect()).toBeDisabled();
    expect(screen.queryByRole('combobox', { name: 'Voice' })).toBeNull();
  };
  const expectShown = () => {
    expect(voiceSlot()).not.toHaveStyle({ visibility: 'hidden' });
    expect(voiceSlot()).not.toHaveAttribute('aria-hidden');
    expect(voiceSelect()).toBeEnabled();
    expect(screen.getByRole('combobox', { name: 'Voice' })).toBe(voiceSelect());
  };

  it('always holds Part, Voice and Verse, in that order, across Part and Voice changes', () => {
    setup();
    expect(labels()).toEqual(['Part', 'Voice', 'Verse']);
    for (const [name, label] of [
      ['Part', 'Tenor'],
      ['Voice', '2'],
      ['Voice', '1'],
      ['Part', 'Soprano'],
    ]) {
      pick(name, label);
      expect(labels()).toEqual(['Part', 'Voice', 'Verse']);
    }
  });

  it('hides and disables the Voice slot for a one-voice part, and shows it for two voices', () => {
    setup();
    expectHidden();
    pick('Part', 'Tenor');
    expectShown();
    pick('Voice', '2');
    expectShown();
    pick('Part', 'Soprano');
    expectHidden();
  });
});
