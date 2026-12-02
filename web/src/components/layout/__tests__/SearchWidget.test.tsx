import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../contexts/SettingsContext', () => ({
  useSettings: () => ({ settings: { general: { searchEngine: 'brave' } } }),
}));
vi.mock('../../../hooks/useLiquidGlass', () => ({ useLiquidGlass: vi.fn() }));
vi.mock('../../../hooks/useSpotifyAccess', () => ({ useSpotifyAccess: () => ({ source: null }) }));

const { SearchWidget } = await import('../GridWidgets');

const original = window.location;
afterEach(() => Object.defineProperty(window, 'location', { value: original, configurable: true }));

describe('SearchWidget', () => {
  it('searches with the chosen engine in this tab, and ignores an empty box', () => {
    const location = { href: '' };
    Object.defineProperty(window, 'location', { value: location, configurable: true });
    render(<SearchWidget />);
    const box = screen.getByRole('searchbox', { name: /Search with Brave/ });
    fireEvent.submit(box);
    expect(location.href).toBe('');
    fireEvent.change(box, { target: { value: 'grid layout' } });
    fireEvent.submit(box);
    expect(location.href).toBe('https://search.brave.com/search?q=grid%20layout');
  });
});
