// VC-046: ScorePicker hands the lane editor its target (the loaded bytes and a save) through
// `onEditTarget`. The save works like "Edit notes": a scan's entry is replaced in Recent scans,
// an opened file gets the edit applied, and the current part and voice stay selected.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { strToU8, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { moveSemitone } from '../../score/laneEdit.ts';
import { readMusicXmlFile, writeMusicXmlFile } from '../../score/musicXmlFile.ts';
import { applyPitchEdits, pitchName, readPitchParts } from '../../score/pitchEdit.ts';
import fixture from '../../score/fixtures/two-parts.musicxml?raw';
import { createMemoryScanStore } from '../../score/scanStore.ts';
import { ScorePicker, type EditTarget } from './ScorePicker.tsx';

const MXL = zipSync({ 'score.musicxml': strToU8(fixture) });
const NOTES_SAVED = 'Your note changes are saved.';
const APPLIED = 'Changes applied. Use Download score to keep the edited file.';

const okFetch = () =>
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(MXL))),
  );
const scan = () =>
  fireEvent.change(screen.getByLabelText('Scan sheet music'), {
    target: { files: [new File(['abc'], 'page.png', { type: 'image/png' })] },
  });
const openScore = () =>
  fireEvent.change(screen.getByLabelText('Open score'), {
    target: { files: [new File([fixture], 'two-parts.musicxml')] },
  });
const heading = () => screen.findByRole('heading', { name: 'Two Parts' }, { timeout: 5000 });
const flush = (ms = 30) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

/** Example A: Soprano bar 2 note 2 F♯4 a semitone down, written into the target's bytes. */
function exampleA(bytes: Uint8Array): Uint8Array {
  const source = readMusicXmlFile(bytes);
  const parts = readPitchParts(source.doc);
  const note = parts[0].notes.find(
    (n) => parts[0].bars[n.measureIndex].number === '2' && pitchName(n.original) === 'F♯4',
  )!;
  applyPitchEdits(source.doc, moveSemitone(parts[0], new Map(), note.index, -1));
  return writeMusicXmlFile(source, source.doc);
}

const setup = (props: { omrUrl?: string } = {}) => {
  const targets: EditTarget[] = [];
  const onSelect = vi.fn();
  render(
    <ScorePicker
      {...props}
      scanStore={createMemoryScanStore()}
      onSelect={onSelect}
      onEditTarget={(target) => targets.push(target)}
    />,
  );
  return { targets, onSelect };
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('VC-046: onEditTarget', () => {
  it('hands a scan its bytes, and its save replaces the entry with the notes status', async () => {
    okFetch();
    const { targets } = setup({ omrUrl: 'http://omr.test' });
    scan();
    await heading();
    expect(targets).toHaveLength(1);
    expect(Array.from(targets[0].bytes)).toEqual(Array.from(MXL));
    expect(screen.getByRole('button', { name: 'Revert to scan' })).toBeDisabled();

    act(() => targets[0].save(exampleA(targets[0].bytes)));
    await screen.findByText(NOTES_SAVED);
    expect(screen.getByRole('button', { name: 'Revert to scan' })).toBeEnabled();
    expect(screen.getByRole('radio', { name: 'Soprano: 6 notes, F4–G5' })).toBeInTheDocument();
    // The new show hands out the saved bytes.
    expect(targets).toHaveLength(2);
    expect(Array.from(targets[1].bytes)).not.toEqual(Array.from(MXL));
  });

  it('keeps the current part and voice when a scan is saved', async () => {
    okFetch();
    const { targets, onSelect } = setup({ omrUrl: 'http://omr.test' });
    scan();
    await heading();
    fireEvent.click(screen.getByRole('radio', { name: /^Tenor/ }));
    fireEvent.click(screen.getByRole('radio', { name: /^Voice 2/ }));
    expect(onSelect).toHaveBeenLastCalledWith(expect.anything(), 'P2', '2');
    act(() => targets.at(-1)!.save(exampleA(targets.at(-1)!.bytes)));
    await screen.findByText(NOTES_SAVED);
    expect(onSelect).toHaveBeenLastCalledWith(expect.anything(), 'P2', '2');
    expect(screen.getByRole('radio', { name: /^Tenor/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /^Voice 2/ })).toBeChecked();
  });

  it('hands an opened file its bytes, and its save applies the edit', async () => {
    const { targets, onSelect } = setup();
    openScore();
    await heading();
    await waitFor(() => expect(targets).toHaveLength(1));
    expect(new TextDecoder().decode(targets[0].bytes)).toBe(fixture);
    fireEvent.click(screen.getByRole('radio', { name: /^Soprano/ }));
    act(() => targets[0].save(exampleA(targets[0].bytes)));
    await screen.findByText(APPLIED);
    await flush();
    expect(screen.getByRole('radio', { name: 'Soprano: 6 notes, F4–G5' })).toBeChecked();
    expect(onSelect).toHaveBeenLastCalledWith(expect.anything(), 'P1');
    expect(screen.queryByRole('button', { name: 'Revert to scan' })).toBeNull();
  });
});
