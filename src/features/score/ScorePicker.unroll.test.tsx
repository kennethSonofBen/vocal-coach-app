import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ScorePicker } from './ScorePicker.tsx';
import * as unroll from '../../score/unroll.ts';

vi.mock('../../score/unroll.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../score/unroll.ts')>();
  return { ...actual, unrollScore: vi.fn(actual.unrollScore) };
});

const choose = (content: string, name: string) =>
  fireEvent.change(screen.getByLabelText('Open score'), {
    target: { files: [new File([content], name)] },
  });

const a4 = '<note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration></note>';
const g3 = '<note><pitch><step>G</step><octave>3</octave></pitch><duration>1</duration></note>';
const repeatXml =
  '<score-partwise><part-list>' +
  '<score-part id="P1"><part-name>Solo</part-name></score-part>' +
  '<score-part id="P2"><part-name>Bass</part-name></score-part></part-list>' +
  `<part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes><barline location="left"><repeat direction="forward"/></barline>${a4.repeat(4)}<barline location="right"><repeat direction="backward"/></barline></measure></part>` +
  `<part id="P2"><measure number="1"><attributes><divisions>1</divisions></attributes>${g3.repeat(2)}</measure></part>` +
  '</score-partwise>';

describe('VC-018 AC wiring: ScorePicker unrolls once and labels use the written score', () => {
  it('calls unrollScore once per load and passes the performed score to onSelect', async () => {
    const spy = vi.mocked(unroll.unrollScore);
    spy.mockClear();
    const onSelect = vi.fn();
    render(<ScorePicker onSelect={onSelect} />);
    choose(repeatXml, 'rep.musicxml');
    expect(
      await screen.findByRole('radio', { name: 'Solo: 4 notes, A4–A4' }, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Bass: 2 notes, G3–G3' })).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('radio', { name: /^Solo/ }));
    await waitFor(() => expect(onSelect).toHaveBeenCalled(), { timeout: 5000 });
    const [selected, partId] = onSelect.mock.lastCall!;
    expect(partId).toBe('P1');
    expect(selected).toBe(spy.mock.results[0].value);
    expect(selected.parts[0].notes).toHaveLength(8);
    expect(selected.parts[1].notes).toHaveLength(4);
    expect(selected.measures.map((m: { pass?: number }) => m.pass)).toEqual([1, 2]);

    // picking another part does not unroll again
    fireEvent.click(screen.getByRole('radio', { name: /^Bass/ }));
    await waitFor(() => expect(onSelect.mock.lastCall?.[1]).toBe('P2'));
    expect(onSelect.mock.lastCall?.[0]).toBe(selected);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
