// VC-015 AC: App passes import.meta.env.VITE_OMR_URL to ScorePicker.
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App.tsx';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('VC-015 AC: App wires VITE_OMR_URL', () => {
  it('enables scanning and posts to VITE_OMR_URL/convert when it is set', () => {
    vi.stubEnv('VITE_OMR_URL', 'http://omr.test');
    const fetchMock = vi.fn<typeof fetch>(() => new Promise<Response>(() => {}));
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);
    const input = screen.getByLabelText('Scan sheet music');
    expect(input).toBeEnabled();
    fireEvent.change(input, {
      target: { files: [new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'p.png')] },
    });
    expect(fetchMock.mock.lastCall?.[0]).toBe('http://omr.test/convert');
  });

  it('disables scanning when VITE_OMR_URL is not set', () => {
    vi.stubEnv('VITE_OMR_URL', '');
    render(<App />);
    expect(screen.getByLabelText('Scan sheet music')).toBeDisabled();
    expect(screen.getByText(/Scanning needs an OMR service/)).toBeInTheDocument();
  });
});
