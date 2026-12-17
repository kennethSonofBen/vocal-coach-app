// VC-030 wiring: ScorePicker shares lyrics before splitting, so the voices without words of
// their own get them (docs/specs/VC-030.md).
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import hymn from '../../../e2e/fixtures/hymn-shared-lyrics.musicxml?raw';
import satb from '../../../e2e/fixtures/satb-two-staves.musicxml?raw';
import type { Note, Score } from '../../score/types.ts';
import { ScorePicker } from './ScorePicker.tsx';

const choose = (content: string, name: string) =>
  fireEvent.change(screen.getByLabelText('Open score'), {
    target: { files: [new File([content], name)] },
  });

/** Opens `xml`, picks the part named `name` and returns the notes passed to `onSelect`. */
async function pick(
  xml: string,
  file: string,
  name: string,
): Promise<{ score: Score; notes: Note[] }> {
  const onSelect = vi.fn();
  render(<ScorePicker onSelect={onSelect} />);
  choose(xml, file);
  fireEvent.click(
    await screen.findByRole('radio', { name: new RegExp(`^${name}`) }, { timeout: 5000 }),
  );
  await waitFor(() => expect(onSelect).toHaveBeenCalled());
  const [score, partId] = onSelect.mock.lastCall! as [Score, string];
  const part = score.parts.find((p) => p.id === partId);
  expect(part?.name).toBe(name);
  return { score, notes: part!.notes };
}

describe('VC-030 AC wiring: ScorePicker runs shareLyrics before the split', () => {
  it('hymn fixture, Tenor: the first pass carries "Sing we now Peace on earth" (verse 1)', async () => {
    const { score, notes } = await pick(hymn, 'hymn-shared-lyrics.musicxml', 'Tenor');
    const firstPass = notes.filter((n) => score.measures[n.measureIndex].pass === 1);
    const texts = firstPass.flatMap((n) =>
      n.lyrics.filter((l) => l.verse === '1').map((l) => l.text),
    );
    expect(texts.join(' ')).toBe('Sing we now Peace on earth');
  });

  it('satb-two-staves, Alto: the notes carry lyrics', async () => {
    const { notes } = await pick(satb, 'satb-two-staves.musicxml', 'Alto');
    const texts = notes.flatMap((n) => n.lyrics.map((l) => l.text));
    expect(texts.join(' ')).toBe('Glo ry be to God on high now');
  });
});
