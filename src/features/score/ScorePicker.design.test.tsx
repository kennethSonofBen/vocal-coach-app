import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import fixture from '../../score/fixtures/two-parts.musicxml?raw';
import { ScorePicker } from './ScorePicker.tsx';

const HERO = 'What are you singing today?';

describe('VC-021: score picker design', () => {
  it('shows the hero and two open cards before a score is loaded', () => {
    render(<ScorePicker scanStore={null} />);
    expect(screen.getByRole('heading', { level: 2, name: HERO })).toBeInTheDocument();
    expect(
      screen.getByText(
        'Open a MusicXML score or scan a page of sheet music, then choose the part you sing.',
      ),
    ).toBeInTheDocument();
    const cards = document.querySelectorAll('.open-cards > .open-card');
    expect(cards).toHaveLength(2);
    expect(document.querySelector('.open-cards')).not.toHaveClass('open-cards--compact');
    for (const card of cards) {
      expect(card.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    }
  });

  it.each(['Open score', 'Scan sheet music'])(
    '"%s": the description sits outside the label and describes the input',
    (name) => {
      render(<ScorePicker scanStore={null} omrUrl="http://omr.test" />);
      const input = screen.getByLabelText(name);
      const id = input.getAttribute('aria-describedby')!;
      const description = document.getElementById(id)!;
      expect(description).toHaveClass('open-card__desc');
      expect(description.closest('label')).toBeNull();
      expect(description.closest('.open-card')).toBe(input.closest('.open-card'));
      expect(input.closest('label')).toHaveTextContent(new RegExp(`^${name}$`));
    },
  );

  it('after loading: no hero, compact cards, part cards in a part grid', async () => {
    render(<ScorePicker scanStore={null} />);
    fireEvent.change(screen.getByLabelText('Open score'), {
      target: { files: [new File([fixture], 'two-parts.musicxml')] },
    });
    await screen.findByRole('heading', { name: 'Two Parts' });
    expect(screen.queryByRole('heading', { name: HERO })).not.toBeInTheDocument();
    expect(document.querySelector('.open-cards')).toHaveClass('open-cards--compact');
    const tenor = screen.getByRole('radio', { name: /^Tenor/ });
    expect(tenor.closest('label')).toHaveClass('part-card');
    expect(tenor.closest('fieldset')).toHaveClass('part-grid');
  });

  it('the error is an alert with the alert class', async () => {
    render(<ScorePicker scanStore={null} />);
    fireEvent.change(screen.getByLabelText('Open score'), {
      target: { files: [new File(['not xml'], 'x.txt')] },
    });
    expect(await screen.findByRole('alert')).toHaveClass('alert');
  });
});
