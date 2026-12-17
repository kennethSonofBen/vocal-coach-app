// VC-046: the lane editor's state. The read error (bytes that don't parse, or of another score),
// selection bounds, and the save handing the target re-parsable bytes (example A).
import { act, renderHook } from '@testing-library/react';
import { strToU8 } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import hymnXml from '../../../e2e/fixtures/hymn-shared-lyrics.musicxml?raw';
import fixture from '../../score/fixtures/two-parts.musicxml?raw';
import { readMusicXmlFile } from '../../score/musicXmlFile.ts';
import { parseMusicXmlDocument } from '../../score/parseMusicXml.ts';
import type { Note } from '../../score/types.ts';
import { READ_ERROR, useLaneEdit } from './useLaneEdit.ts';

const soprano = (): Note[] =>
  parseMusicXmlDocument(readMusicXmlFile(strToU8(fixture)).doc).parts[0].notes;

function setup(bytes: Uint8Array, notes = soprano()) {
  const save = vi.fn();
  const hook = renderHook(() => useLaneEdit({ bytes, save }, notes));
  return { ...hook, save, notes };
}

describe('VC-046: useLaneEdit', () => {
  it('starts on the first note with no edits; the drawn notes are the same array', () => {
    const { result, notes } = setup(strToU8(fixture));
    expect(result.current.active).toBe(false);
    expect(result.current.drawn).toBe(notes);
    act(() => result.current.start());
    expect(result.current.active).toBe(true);
    expect(result.current.error).toBe(false);
    expect(result.current.info).toBe('Bar 0: G4');
    expect(result.current.count).toBe('No notes changed');
    expect(result.current.drawn).toBe(notes);
    expect(result.current.canPrevious).toBe(false);
    expect(result.current.canSave).toBe(false);
  });

  it.each([
    ['bytes of another score', strToU8(hymnXml)],
    ['bytes that are not MusicXML', strToU8('not a score')],
  ])('shows the read error for %s, with only Stop editing', (_, bytes) => {
    const { result } = setup(bytes);
    act(() => result.current.start());
    expect(result.current.error).toBe(true);
    expect(result.current.info).toBe(READ_ERROR);
    expect(result.current.count).toBe('');
    expect(result.current).toMatchObject({
      canPrevious: false,
      canNext: false,
      canUp: false,
      canDown: false,
      canSave: false,
    });
    act(() => result.current.move(1));
    expect(result.current.info).toBe(READ_ERROR);
    act(() => result.current.stop());
    expect(result.current.active).toBe(false);
  });

  it('saves example A: the bytes re-parse with only F♯4 → F4, and edit mode ends', () => {
    const { result, save } = setup(strToU8(fixture));
    act(() => result.current.start());
    for (let i = 0; i < 5; i++) act(() => result.current.next());
    expect(result.current.info).toBe('Bar 2: F♯4');
    expect(result.current.canNext).toBe(false);
    act(() => result.current.move(-1));
    expect(result.current.drawn.map((n) => n.midi)).toEqual(
      soprano().map((n) => (n.midi === 66 ? 65 : n.midi)),
    );
    act(() => result.current.save());
    expect(save).toHaveBeenCalledTimes(1);
    const saved = parseMusicXmlDocument(readMusicXmlFile(save.mock.calls[0][0]).doc);
    const before = soprano();
    const after = saved.parts[0].notes;
    expect(after.map((n) => [n.startQuarter, n.midi])).toEqual(
      before.map((n) => [n.startQuarter, n.midi === 66 ? 65 : n.midi]),
    );
    expect(result.current.active).toBe(false);
  });

  it('does not save with no changes', () => {
    const { result, save } = setup(strToU8(fixture));
    act(() => result.current.start());
    act(() => result.current.save());
    expect(save).not.toHaveBeenCalled();
    expect(result.current.active).toBe(true);
  });
});
