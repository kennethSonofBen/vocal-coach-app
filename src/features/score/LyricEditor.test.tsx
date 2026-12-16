// VC-041: the lyric editor dialog on two-parts.musicxml (P1 "Soprano" voice 1 has lyrics; P2
// "Tenor" has voices 1 and 2 and none).
import { fireEvent, render, screen, within } from '@testing-library/react';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import fixture from '../../score/fixtures/two-parts.musicxml?raw';
import { isZip } from '../../score/loadScoreFile.ts';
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
