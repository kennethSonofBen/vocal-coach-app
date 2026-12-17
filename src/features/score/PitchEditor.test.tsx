// VC-043: the Edit notes dialog on two-parts.musicxml (Soprano and a Tenor written an octave
// up), the Hark scan (two parts both named "Voice") and inline documents.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { strFromU8, strToU8 } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import fixture from '../../score/fixtures/two-parts.musicxml?raw';
import { readMusicXmlFile } from '../../score/musicXmlFile.ts';
import { parseMusicXmlDocument } from '../../score/parseMusicXml.ts';
import { PitchEditor } from './PitchEditor.tsx';

// The app's tsconfig has no Node types; Vitest runs in Node (from the project root), so load
// node:fs untyped.
const NODE_FS = 'node:fs';
const readHark = async () => {
  const fs = (await import(/* @vite-ignore */ NODE_FS)) as {
    readFileSync: (path: string) => Uint8Array;
  };
  return new Uint8Array(fs.readFileSync('e2e/fixtures/hark-herald-scan.mxl'));
};

const setup = (bytes: Uint8Array = strToU8(fixture), title = 'Two Parts') => {
  const onSave = vi.fn<(bytes: Uint8Array) => void>();
  const onClose = vi.fn();
  render(<PitchEditor title={title} bytes={bytes} onSave={onSave} onClose={onClose} />);
  return { onSave, onClose };
};

const dialog = () => screen.getByRole('dialog', { name: /^Edit notes: / });
const select = (name: string) =>
  within(dialog()).getByRole('combobox', { name }) as HTMLSelectElement;
const row = (name: string) => within(dialog()).getByRole('group', { name });
const rowSelect = (rowName: string, name: string) =>
  within(row(rowName)).getByRole('combobox', { name }) as HTMLSelectElement;
const was = (rowName: string) => row(rowName).querySelector('.pitch-row__was')!.textContent;
const rowNames = () =>
  within(dialog())
    .queryAllByRole('group')
    .map((g) => g.getAttribute('aria-label'));
const count = () => dialog().querySelector('.pitch-editor__count')!.textContent;
const goToBar = (value: number) => fireEvent.change(select('Bar'), { target: { value } });
const pick = (rowName: string, name: string, value: string | number) =>
  fireEvent.change(rowSelect(rowName, name), { target: { value: String(value) } });
const button = (name: string) => screen.getByRole('button', { name });

describe('VC-043: opening the dialog', () => {
  it('shows the first part and its first bar with a note, and focuses the first Step', () => {
    setup();
    expect(dialog()).toHaveAttribute('aria-modal', 'true');
    expect(within(dialog()).getByRole('heading', { name: 'Edit notes: Two Parts' })).toBeVisible();
    expect(select('Part').selectedOptions[0].textContent).toBe('Soprano');
    expect(select('Bar').selectedOptions[0].textContent).toBe('Bar 0');
    expect(Array.from(select('Bar').options).map((o) => o.textContent)).toEqual([
      'Bar 0',
      'Bar 1',
      'Bar 2',
    ]);
    expect(rowNames()).toEqual(['Voice 1, note 1']);
    expect(document.activeElement).toBe(rowSelect('Voice 1, note 1', 'Step'));
    expect(screen.getByText('Pitches as written on the page.')).toBeInTheDocument();
    expect(count()).toBe('No notes changed');
  });

  it('names parts that share a name with " (k)"', async () => {
    setup(await readHark(), 'Hark');
    expect(Array.from(select('Part').options).map((o) => o.textContent)).toEqual([
      'Voice (1)',
      'Voice (2)',
    ]);
  });

  it('focuses the Part select when the bar has no rows, and says so', () => {
    const xml = `<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Solo</part-name></score-part></part-list>
  <part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes><note><rest/><duration>4</duration></note></measure></part>
</score-partwise>`;
    setup(strToU8(xml), 'Rests');
    expect(screen.getByText('No notes in this bar.')).toBeInTheDocument();
    expect(document.activeElement).toBe(select('Part'));
  });

  it('shows an alert and only Close when the file cannot be read', () => {
    const { onClose } = setup(strToU8('not xml'), 'Broken');
    expect(within(dialog()).getByRole('alert')).toHaveTextContent(
      'This score could not be read for editing.',
    );
    expect(screen.queryByRole('button', { name: 'Save notes' })).toBeNull();
    fireEvent.click(button('Close without saving'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('VC-043: navigation and rows', () => {
  it('moves bar by bar and disables Previous and Next at the ends', () => {
    setup();
    expect(button('Previous bar')).toBeDisabled();
    expect(button('Next bar')).toBeEnabled();
    fireEvent.click(button('Next bar'));
    expect(select('Bar').selectedOptions[0].textContent).toBe('Bar 1');
    fireEvent.click(button('Next bar'));
    expect(button('Next bar')).toBeDisabled();
    expect(button('Previous bar')).toBeEnabled();
    fireEvent.click(button('Previous bar'));
    expect(select('Bar').selectedOptions[0].textContent).toBe('Bar 1');
  });

  it('moves focus to the Bar select when Next or Previous bar disables itself', () => {
    const { onClose } = setup();
    button('Next bar').focus();
    fireEvent.click(button('Next bar'));
    // Still enabled after one step, so it keeps focus.
    expect(button('Next bar')).toHaveFocus();
    fireEvent.click(button('Next bar'));
    expect(button('Next bar')).toBeDisabled();
    expect(select('Bar')).toHaveFocus();
    button('Previous bar').focus();
    fireEvent.click(button('Previous bar'));
    expect(button('Previous bar')).toHaveFocus();
    fireEvent.click(button('Previous bar'));
    expect(button('Previous bar')).toBeDisabled();
    expect(select('Bar')).toHaveFocus();
    // Escape from there still reaches the dialog.
    fireEvent.keyDown(select('Bar'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('lists two-parts rows with chord labels, the tie text, and voices of the Tenor', () => {
    setup();
    goToBar(1);
    expect(rowNames()).toEqual([
      'Voice 1, note 1',
      'Voice 1, note 2',
      'Voice 1, note 2, chord 2',
      'Voice 1, note 3',
    ]);
    expect(row('Voice 1, note 2, chord 2')).toHaveTextContent('Note 2, chord 2');
    expect(rowSelect('Voice 1, note 3', 'Step').value).toBe('G');
    expect(rowSelect('Voice 1, note 3', 'Octave').value).toBe('5');
    expect(
      Array.from(rowSelect('Voice 1, note 1', 'Accidental').options).map((o) => o.textContent),
    ).toEqual(['♭♭', '♭', '♮', '♯', '♯♯']);
    goToBar(2);
    expect(row('Voice 1, note 1')).toHaveTextContent('G5, tied from bar 1');
    expect(within(row('Voice 1, note 1')).queryByRole('combobox')).toBeNull();
    expect(rowSelect('Voice 1, note 2', 'Accidental').selectedOptions[0].textContent).toBe('♯');
    // A single-voice part has no voice headings.
    expect(within(dialog()).queryByRole('heading', { name: /^Voice / })).toBeNull();

    fireEvent.change(select('Part'), { target: { value: '1' } });
    // The bar index is kept.
    expect(select('Bar').selectedOptions[0].textContent).toBe('Bar 2');
    goToBar(1);
    expect(rowNames()).toEqual(['Voice 1, note 1', 'Voice 1, note 2', 'Voice 2, note 1']);
    expect(within(dialog()).getByRole('heading', { name: 'Voice 2' })).toBeInTheDocument();
  });

  it('shows the transpose line for the Tenor only', () => {
    setup();
    expect(dialog().querySelector('.pitch-editor__hint')!.textContent).toBe(
      'Pitches as written on the page.',
    );
    fireEvent.change(select('Part'), { target: { value: '1' } });
    expect(dialog().querySelector('.pitch-editor__hint')!.textContent).toBe(
      'Pitches as written on the page. This part sounds an octave lower than written.',
    );
  });
});

describe('VC-043: editing', () => {
  it('example C: a sharp on note 1 carries to the chord C5, both show "was"', () => {
    setup();
    goToBar(1);
    expect(was('Voice 1, note 1')).toBe(' ');
    pick('Voice 1, note 1', 'Accidental', 1);
    expect(was('Voice 1, note 1')).toBe('was C5');
    expect(was('Voice 1, note 2, chord 2')).toBe('was C5');
    expect(rowSelect('Voice 1, note 2, chord 2', 'Accidental').value).toBe('1');
    expect(was('Voice 1, note 2')).toBe(' ');
    expect(count()).toBe('2 notes changed');
  });

  it('a step choice goes to the nearest octave and resets a picked accidental', () => {
    setup();
    goToBar(1);
    pick('Voice 1, note 1', 'Accidental', 1);
    pick('Voice 1, note 1', 'Step', 'B');
    expect(rowSelect('Voice 1, note 1', 'Octave').value).toBe('4');
    expect(rowSelect('Voice 1, note 1', 'Accidental').value).toBe('0');
    expect(was('Voice 1, note 1')).toBe('was C5');
    // Back to C: the file's pitch, so "was" goes and the count drops.
    pick('Voice 1, note 1', 'Step', 'C');
    expect(rowSelect('Voice 1, note 1', 'Octave').value).toBe('5');
    expect(was('Voice 1, note 1')).toBe(' ');
    expect(count()).toBe('No notes changed');
  });

  it('keeps edits across bars and parts', () => {
    setup();
    pick('Voice 1, note 1', 'Octave', 5);
    goToBar(2);
    pick('Voice 1, note 2', 'Accidental', 0);
    fireEvent.change(select('Part'), { target: { value: '1' } });
    goToBar(0);
    pick('Voice 1, note 1', 'Step', 'A');
    expect(count()).toBe('3 notes changed');
    fireEvent.change(select('Part'), { target: { value: '0' } });
    expect(rowSelect('Voice 1, note 1', 'Octave').value).toBe('5');
    goToBar(2);
    expect(rowSelect('Voice 1, note 2', 'Accidental').value).toBe('0');
    expect(count()).toBe('3 notes changed');
  });
});

describe('VC-043: saving and closing', () => {
  it('Save hands over the file with the edits', () => {
    const { onSave, onClose } = setup();
    goToBar(2);
    pick('Voice 1, note 2', 'Accidental', 0);
    expect(count()).toBe('1 note changed');
    fireEvent.click(button('Save notes'));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    const bytes = onSave.mock.calls[0][0];
    expect(strFromU8(bytes)).toContain('<pitch><step>F</step><octave>4</octave></pitch>');
    const soprano = parseMusicXmlDocument(readMusicXmlFile(bytes).doc).parts[0];
    expect(soprano.notes.map((n) => n.midi)).toContain(65);
    expect(soprano.notes.map((n) => n.midi)).not.toContain(66);
  });

  it('Save with nothing changed closes without saving', () => {
    const { onSave, onClose } = setup();
    fireEvent.click(button('Save notes'));
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Close without saving closes', () => {
    const { onSave, onClose } = setup();
    pick('Voice 1, note 1', 'Step', 'A');
    fireEvent.click(button('Close without saving'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('Escape closes when nothing changed, and does nothing otherwise', () => {
    const { onClose } = setup();
    pick('Voice 1, note 1', 'Step', 'A');
    fireEvent.keyDown(dialog(), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    pick('Voice 1, note 1', 'Step', 'G');
    expect(count()).toBe('No notes changed');
    fireEvent.keyDown(dialog(), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
