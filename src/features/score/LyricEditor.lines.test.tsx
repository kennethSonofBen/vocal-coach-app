// VC-052: the lyric editor opens on the practised part and voice, names parts as the app does
// and shows syllables borrowed from another voice as grey placeholders.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { strFromU8, strToU8 } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import hymnXml from '../../../e2e/fixtures/hymn-shared-lyrics.musicxml?raw';
import fixture from '../../score/fixtures/two-parts.musicxml?raw';
import { applyLyricEdits } from '../../score/lyricEdit.ts';
import { readMusicXmlFile, writeMusicXmlFile } from '../../score/musicXmlFile.ts';
import { parseMusicXml } from '../../score/parseMusicXml.ts';
import { LyricEditor } from './LyricEditor.tsx';

// The app's tsconfig has no Node types; Vitest runs in Node (from the project root), so load
// node:fs untyped.
const NODE_FS = 'node:fs';
const readHark = async () => {
  const fs = (await import(/* @vite-ignore */ NODE_FS)) as {
    readFileSync: (path: string) => Uint8Array;
  };
  return new Uint8Array(fs.readFileSync('e2e/fixtures/hark-herald-scan.mxl'));
};

const setup = (bytes: Uint8Array, partId?: string, voice?: string) => {
  const onSave = vi.fn<(bytes: Uint8Array) => void>();
  const onClose = vi.fn();
  render(
    <LyricEditor
      title="Song"
      bytes={bytes}
      partId={partId}
      voice={voice}
      onSave={onSave}
      onClose={onClose}
    />,
  );
  return { onSave, onClose };
};
const hymn = (partId?: string) => setup(strToU8(hymnXml), partId);

const dialog = () => screen.getByRole('dialog', { name: 'Edit lyrics: Song' });
const textboxes = () => within(dialog()).queryAllByRole('textbox') as HTMLInputElement[];
const labels = () => textboxes().map((f) => f.getAttribute('aria-label'));
const values = () => textboxes().map((f) => f.value);
const placeholders = () => textboxes().map((f) => f.placeholder);
const field = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement;
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const combo = (name: string) => screen.getByRole('combobox', { name }) as HTMLSelectElement;
const options = (name: string) =>
  within(combo(name))
    .getAllByRole('option')
    .map((o) => o.textContent);
const pick = (name: string, label: string) => {
  const option = Array.from(combo(name).options).find((o) => o.textContent === label)!;
  fireEvent.change(combo(name), { target: { value: option.value } });
};
const button = (name: string) => screen.getByRole('button', { name });
const hint = () => dialog().querySelector('.lyric-editor__hint');
const escape = () => fireEvent.keyDown(document.activeElement ?? dialog(), { key: 'Escape' });

const TENOR_1 = ['Sing', 'we', 'now', 'Peace on', 'earth'];

describe('VC-052 LyricEditor: opens on the practised line', () => {
  it('Hark with Tenor practised: Part Tenor, app part names, no Voice select, A3 focused', async () => {
    setup(await readHark(), 'P2~upper');
    expect(combo('Part')).toHaveDisplayValue('Tenor');
    expect(options('Part')).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass']);
    expect(screen.queryByRole('combobox', { name: 'Voice' })).toBeNull();
    expect(labels()).toHaveLength(70);
    expect(document.activeElement).toBe(field('Bar 1, note 1, A3'));
  });

  it('two-parts with Tenor voice 2 practised: Part Tenor, Voice 2, one field A4', () => {
    setup(strToU8(fixture), 'P2', '2');
    expect(combo('Part')).toHaveDisplayValue('Tenor');
    expect(combo('Voice')).toHaveDisplayValue('2');
    expect(labels()).toEqual(['Bar 1, note 1, A4']);
  });

  it('a practised part with All voices opens its line with most lyrics (ties: lowest)', () => {
    setup(strToU8(fixture), 'P2');
    expect(combo('Part')).toHaveDisplayValue('Tenor');
    expect(combo('Voice')).toHaveDisplayValue('1');
  });

  it('an unknown practised part opens the first part with a lyric', () => {
    setup(strToU8(fixture), 'P9');
    expect(combo('Part')).toHaveDisplayValue('Soprano');
  });

  it('numbers part names that repeat', () => {
    setup(
      strToU8(fixture.replace('<part-name>Tenor</part-name>', '<part-name>Soprano</part-name>')),
    );
    expect(options('Part')).toEqual(['Soprano (1)', 'Soprano (2)']);
  });
});

describe('VC-052 LyricEditor: borrowed syllables', () => {
  it('hymn-shared Tenor: placeholders from Alto, empty values, dashed class, description', () => {
    hymn('P2~1');
    expect(placeholders()).toEqual(TENOR_1);
    expect(values()).toEqual(['', '', '', '', '']);
    for (const input of textboxes()) {
      expect(input.closest('label')).toHaveClass('lyric-field--borrowed');
      expect(input).toHaveAccessibleDescription('Borrowed from Alto');
      expect(input.title).toBe(input.placeholder);
    }
    expect(options('Verse')).toEqual(['1', '2']);
    pick('Verse', '2');
    expect(placeholders()).toEqual(['Hear', 'the', 'bells', 'ringing', 'out']);
  });

  it('Hark Tenor: Bar 1, note 1, A3 shows Hark! borrowed from Alto', async () => {
    setup(await readHark(), 'P2~upper');
    const first = field('Bar 1, note 1, A3');
    expect(first.value).toBe('');
    expect(first.placeholder).toBe('Hark!');
    expect(first).toHaveAccessibleDescription('Borrowed from Alto');
  });

  it('hymn-shared Soprano: own Peace, borrowed others, C5 neither', () => {
    hymn('P1~1');
    expect(field('Bar 2, note 1, E5').value).toBe('Peace');
    expect(field('Bar 2, note 1, E5')).toHaveAccessibleDescription('');
    expect(field('Bar 1, note 3, C5').placeholder).toBe('');
    expect(field('Bar 1, note 3, C5').closest('label')).not.toHaveClass('lyric-field--borrowed');
    expect(placeholders().filter((p) => p !== '')).toEqual(['Sing', 'we', 'now', 'on', 'earth']);
  });

  it('typing drops the description; clearing brings the placeholder and description back', () => {
    hymn('P2~1');
    type('Bar 1, note 1, G3', 'Hi');
    expect(field('Bar 1, note 1, G3').value).toBe('Hi');
    expect(field('Bar 1, note 1, G3')).toHaveAccessibleDescription('');
    expect(field('Bar 1, note 1, G3').closest('label')).not.toHaveClass('lyric-field--borrowed');
    type('Bar 1, note 1, G3', '');
    expect(field('Bar 1, note 1, G3').placeholder).toBe('Sing');
    expect(field('Bar 1, note 1, G3')).toHaveAccessibleDescription('Borrowed from Alto');
  });

  it('Escape closes with only untouched borrowed fields', () => {
    const { onClose } = hymn('P2~1');
    escape();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows one hint for the line and verse, kept while typing, gone for a line without loans', () => {
    hymn('P2~1');
    expect(hint()).toHaveTextContent(
      'Grey syllables are borrowed from Alto. Type to give Tenor its own.',
    );
    expect(dialog().querySelectorAll('.lyric-editor__hint')).toHaveLength(1);
    TENOR_1.forEach((word, i) => type(labels()[i]!, word));
    expect(hint()).toHaveTextContent('borrowed from Alto');
    pick('Part', 'Alto');
    expect(hint()).toBeNull();
    pick('Part', 'Bass');
    expect(hint()).toHaveTextContent('Type to give Bass its own.');
  });

  it('the hint sits at the top of the scrolling body', () => {
    hymn('P2~1');
    const body = dialog().querySelector('.dialog__body')!;
    expect(body.firstElementChild).toBe(hint());
  });

  it("names each line's own donor (satb-two-staves: Bass from Tenor, Alto from Soprano)", async () => {
    const satb = (
      (await import('../../../e2e/fixtures/satb-two-staves.musicxml?raw')) as { default: string }
    ).default;
    setup(strToU8(satb), 'P2~2');
    expect(hint()).toHaveTextContent(
      'Grey syllables are borrowed from Tenor. Type to give Bass its own.',
    );
    pick('Part', 'Alto');
    expect(hint()).toHaveTextContent('borrowed from Soprano.');
  });
});

describe('VC-052 LyricEditor: editing and saving lines', () => {
  it('a chord slot shared by Tenor and Bass changes in both', async () => {
    setup(await readHark(), 'P2~upper');
    type('Bar 1, note 1, A3', 'Hark!');
    pick('Part', 'Bass');
    expect(field('Bar 1, note 1, F3').value).toBe('Hark!');
  });

  it('Save writes the file as VC-041 does', async () => {
    const bytes = await readHark();
    // The zip headers hold a modification time, so fix the clock for both writes.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 11, 17, 12, 0, 0));
      const { onSave } = setup(bytes, 'P2~upper');
      type('Bar 1, note 1, A3', 'Hark!');
      fireEvent.click(button('Save lyrics'));
      const source = readMusicXmlFile(bytes);
      applyLyricEdits(source.doc, [
        { partId: 'P2', voice: '1', verse: '1', slot: 0, value: 'Hark!' },
      ]);
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(onSave.mock.calls[0][0]).toEqual(writeMusicXmlFile(source, source.doc));
    } finally {
      vi.useRealTimers();
    }
  });

  it('Save with only untouched borrowed fields writes no lyric', () => {
    const { onSave } = hymn('P2~1');
    fireEvent.click(button('Save lyrics'));
    const saved = parseMusicXml(strFromU8(onSave.mock.calls[0][0]));
    expect(saved.parts[1].notes.every((n) => n.lyrics.length === 0)).toBe(true);
  });

  it('moves shift typed values only, along the line; the From text uses the line label', () => {
    hymn('P2~1');
    type('Bar 1, note 1, G3', 'One');
    type('Bar 1, note 2, G3', 'Two');
    fireEvent.focus(field('Bar 1, note 1, G3'));
    expect(dialog().querySelector('.lyric-editor__from')).toHaveTextContent(
      'From Bar 1, note 1, G3',
    );
    fireEvent.click(button('Move later'));
    expect(values()).toEqual(['', 'One', 'Two', '', '']);
    // Placeholders stay on their slots; fields with a typed value show none.
    expect(placeholders()).toEqual(['Sing', '', '', 'Peace on', 'earth']);
    expect(dialog().querySelector('.lyric-editor__from')).toHaveTextContent(
      'From Bar 1, note 2, G3',
    );
  });
});
