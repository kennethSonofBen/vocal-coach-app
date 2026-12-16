// VC-039 wiring: a breath mark survives ScorePicker's prepare path (shareLyrics, splitVoiceParts,
// unrollScore), so the performed score still has it.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import breaths from '../../../e2e/fixtures/breaths.musicxml?raw';
import type { Score } from '../../score/types.ts';
import { ScorePicker } from './ScorePicker.tsx';

describe('VC-039: breathAfter survives the prepare path', () => {
  it('breaths.musicxml: only the "breathe" note keeps breathAfter in the performed score', async () => {
    const onSelect = vi.fn();
    render(<ScorePicker onSelect={onSelect} />);
    fireEvent.change(screen.getByLabelText('Open score'), {
      target: { files: [new File([breaths], 'breaths.musicxml')] },
    });
    await waitFor(() => expect(onSelect).toHaveBeenCalled(), { timeout: 5000 });
    const [score, partId] = onSelect.mock.lastCall! as [Score, string];
    const notes = score.parts.find((p) => p.id === partId)!.notes;
    const marked = notes.filter((n) => n.breathAfter);
    expect(marked.map((n) => [n.lyrics[0]?.text, n.startQuarter, n.breathAfter])).toEqual([
      ['breathe', 6, true],
    ]);
    expect(notes.filter((n) => 'breathAfter' in n)).toHaveLength(1);
  });
});
