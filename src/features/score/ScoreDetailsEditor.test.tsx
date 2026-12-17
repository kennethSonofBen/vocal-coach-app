// VC-044: the details dialog (part names and tempo) on two-parts.musicxml ("Soprano"/"Tenor",
// one mark of 80 BPM in bar 0), the Hark scan (two "Voice" staves, 100 BPM in bar 1) and inline
// documents.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { strFromU8, strToU8 } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import fixture from '../../score/fixtures/two-parts.musicxml?raw';
import { readMusicXmlFile } from '../../score/musicXmlFile.ts';
import { parseMusicXml } from '../../score/parseMusicXml.ts';
import { ScoreDetailsEditor } from './ScoreDetailsEditor.tsx';

// The app's tsconfig has no Node types; Vitest runs in Node (from the project root), so load
// node:fs untyped.
const NODE_FS = 'node:fs';
const readHark = async () => {
  const fs = (await import(/* @vite-ignore */ NODE_FS)) as {
    readFileSync: (path: string) => Uint8Array;
  };
  return new Uint8Array(fs.readFileSync('e2e/fixtures/hark-herald-scan.mxl'));
};

const NO_TEMPO = `<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Solo</part-name></score-part></part-list>
  <part id="P1"><measure number="3"><attributes><divisions>1</divisions></attributes><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration></note></measure></part>
</score-partwise>`;

const setup = (bytes: Uint8Array = strToU8(fixture), title = 'Two Parts') => {
  const onSave = vi.fn<(bytes: Uint8Array) => void>();
  const onClose = vi.fn();
  render(<ScoreDetailsEditor title={title} bytes={bytes} onSave={onSave} onClose={onClose} />);
  return { onSave, onClose };
};

const dialog = (title = 'Two Parts') =>
  screen.getByRole('dialog', { name: `Edit details: ${title}` });
const field = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement;
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const group = (name: string) => screen.getByRole('group', { name });
const fieldsOf = (name: string) =>
  within(group(name))
    .getAllByRole('textbox')
    .map((f) => [
      ((f as HTMLInputElement).labels?.[0]?.textContent ?? '').trim(),
      (f as HTMLInputElement).value,
    ]);
const listed = () =>
  Array.from(document.querySelectorAll('.details-editor__listed')).map((p) => p.textContent);
const saveButton = () => screen.getByRole('button', { name: 'Save details' });
const escape = () => fireEvent.keyDown(document.activeElement ?? dialog(), { key: 'Escape' });
const saved = (onSave: { mock: { calls: Uint8Array[][] } }) =>
  parseMusicXml(strFromU8(onSave.mock.calls[0][0]));

describe('ScoreDetailsEditor: opening', () => {
  it('is a modal dialog named after the score, laid over the page, focus on the first name', () => {
    setup();
    expect(dialog()).toHaveAttribute('aria-modal', 'true');
    expect(dialog().parentElement).toHaveClass('dialog-backdrop');
    expect(document.activeElement).toBe(field('Name of part 1'));
  });

  it('two-parts: name fields, Listed as lines, the tempo field and the hints', () => {
    setup();
    expect(fieldsOf('Part names')).toEqual([
      ['Name of part 1', 'Soprano'],
      ['Name of part 2', 'Tenor'],
    ]);
    expect(field('Name of part 1')).toHaveAttribute('maxLength', '60');
    expect(listed()).toEqual(['Listed as Soprano', 'Listed as Tenor']);
    expect(
      within(group('Part names')).getByText(
        'A staff with two voices is listed as two parts. Name it like “S. A.” or “Tenor/Bass” to name each voice.',
      ),
    ).toBeInTheDocument();
    expect(fieldsOf('Tempo')).toEqual([['BPM from bar 0', '80']]);
    expect(field('BPM from bar 0')).toHaveAttribute('inputMode', 'decimal');
    expect(field('BPM from bar 0')).not.toHaveAttribute('aria-invalid');
    expect(
      within(group('Tempo')).getByText('Quarter notes per minute, 20 to 400.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/No tempo is set/)).toBeNull();
  });

  it('Hark: two Voice staves listed as SATB, 100 BPM from bar 1', async () => {
    setup(await readHark(), 'Hark');
    expect(fieldsOf('Part names')).toEqual([
      ['Name of part 1', 'Voice'],
      ['Name of part 2', 'Voice'],
    ]);
    expect(listed()).toEqual(['Listed as Soprano and Alto', 'Listed as Tenor and Bass']);
    expect(fieldsOf('Tempo')).toEqual([['BPM from bar 1', '100']]);
  });

  it('a score with no tempo shows one empty field for its first bar and the default line', () => {
    setup(strToU8(NO_TEMPO), 'Solo');
    expect(fieldsOf('Tempo')).toEqual([['BPM from bar 3', '']]);
    expect(field('BPM from bar 3')).toHaveAttribute('placeholder', '120');
    expect(
      screen.getByText('No tempo is set in this file, so it plays at 120 BPM.'),
    ).toBeInTheDocument();
    expect(saveButton()).toBeEnabled();
  });

  it('a file that cannot be read shows the alert and only Close', () => {
    const { onClose } = setup(strToU8('<nope'));
    expect(within(dialog()).getByRole('alert')).toHaveTextContent(
      'This score could not be read for editing.',
    );
    expect(
      within(dialog())
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Close without saving']);
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Close without saving' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Close without saving' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('ScoreDetailsEditor: the Listed as preview', () => {
  it.each([
    [
      ['S. A.', ''],
      ['Listed as Soprano and Alto', 'Listed as Part 2 (upper) and Part 2 (lower)'],
    ],
    [
      ['S. A.', 'T. B.'],
      ['Listed as Soprano and Alto', 'Listed as Tenor and Bass'],
    ],
    [
      ['Women', 'Men'],
      ['Listed as Women (upper) and Women (lower)', 'Listed as Men (upper) and Men (lower)'],
    ],
    // A blank field counts as the shown name.
    [
      ['  ', ''],
      ['Listed as Soprano and Alto', 'Listed as Tenor and Bass'],
    ],
  ])('Hark typed %j', async (typed, expected) => {
    setup(await readHark(), 'Hark');
    if (typed[0]) type('Name of part 1', typed[0]);
    if (typed[1]) type('Name of part 2', typed[1]);
    expect(listed()).toEqual(expected);
  });
});

describe('ScoreDetailsEditor: validation', () => {
  it.each([
    ['19', true],
    ['20', false],
    ['400', false],
    ['401', true],
    ['72.5', false],
    ['72.555', true],
    ['abc', true],
    ['', true],
  ])('BPM %j: invalid %s', (value, invalid) => {
    setup();
    type('BPM from bar 0', value);
    if (invalid) {
      expect(field('BPM from bar 0')).toHaveAttribute('aria-invalid', 'true');
      expect(saveButton()).toBeDisabled();
    } else {
      expect(field('BPM from bar 0')).not.toHaveAttribute('aria-invalid');
      expect(saveButton()).toBeEnabled();
    }
    // The hint never changes.
    expect(screen.getByText('Quarter notes per minute, 20 to 400.')).toBeInTheDocument();
  });

  it('a fixed value enables Save again', () => {
    setup();
    type('BPM from bar 0', '500');
    expect(saveButton()).toBeDisabled();
    type('BPM from bar 0', '72');
    expect(saveButton()).toBeEnabled();
  });
});

describe('ScoreDetailsEditor: saving and closing', () => {
  it('Save hands over bytes with the new names and tempo', () => {
    const { onSave, onClose } = setup();
    type('Name of part 1', '  Sopran  ');
    type('BPM from bar 0', '72');
    fireEvent.click(saveButton());
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    const score = saved(onSave);
    expect(score.parts.map((p) => p.name)).toEqual(['Sopran', 'Tenor']);
    expect(score.tempos).toEqual([{ startQuarter: 0, bpm: 72 }]);
    const xml = strFromU8(onSave.mock.calls[0][0]);
    expect(xml).toContain('<per-minute>72</per-minute>');
    // Abbreviations stay.
    expect(xml).toContain('<part-abbreviation>S.</part-abbreviation>');
  });

  it('a blank name keeps the shown name', () => {
    const { onSave } = setup();
    type('Name of part 2', '');
    fireEvent.click(saveButton());
    expect(saved(onSave).parts.map((p) => p.name)).toEqual(['Soprano', 'Tenor']);
  });

  it('keeps a zip scan a zip', async () => {
    const { onSave } = setup(await readHark(), 'Hark');
    type('Name of part 1', 'S. A.');
    fireEvent.click(saveButton());
    const { doc, zip } = readMusicXmlFile(onSave.mock.calls[0][0]);
    expect(zip).toBeDefined();
    expect(doc.getElementsByTagName('part-name')[0].textContent).toBe('S. A.');
  });

  it('typing a tempo into a score with none inserts a mark', () => {
    const { onSave } = setup(strToU8(NO_TEMPO), 'Solo');
    type('BPM from bar 3', '90');
    fireEvent.click(saveButton());
    expect(saved(onSave).tempos).toEqual([{ startQuarter: 0, bpm: 90 }]);
  });

  it('Close without saving closes and saves nothing', () => {
    const { onSave, onClose } = setup();
    type('Name of part 1', 'Sopran');
    fireEvent.click(screen.getByRole('button', { name: 'Close without saving' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('Escape closes when nothing changed', () => {
    const { onClose } = setup();
    escape();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Escape closes after typing the same values back', () => {
    const { onClose } = setup();
    type('Name of part 1', ' Soprano ');
    type('BPM from bar 0', '80');
    escape();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a name', 'Name of part 1', 'Sopran'],
    ['a tempo', 'BPM from bar 0', '72'],
  ])('Escape does nothing after changing %s', (_, name, value) => {
    const { onClose, onSave } = setup();
    type(name, value);
    escape();
    expect(onClose).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
    expect(dialog()).toBeInTheDocument();
  });
});

describe('ScoreDetailsEditor: Escape with an invalid value', () => {
  it('does nothing, so the typed value is not lost', () => {
    const { onClose } = setup();
    type('BPM from bar 0', '19');
    escape();
    expect(onClose).not.toHaveBeenCalled();
  });
});
