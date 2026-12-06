import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HistorySection } from './HistorySection';

const state = vi.hoisted(() => ({ siteIcons: false }));
vi.mock('../../contexts/SettingsContext', () => ({
  useSettings: () => ({ settings: { general: { showHistory: true }, widgets: { siteIcons: state.siteIcons } } }),
}));
vi.mock('../../hooks/useHistory', () => ({
  relativeTime: () => '1m',
  useHistory: () => ({
    granted: true,
    request: vi.fn(),
    items: [{ url: 'https://example.com/a', title: 'Example page', lastVisitTime: 0, hostname: 'example.com' }],
  }),
}));

beforeEach(() => {
  state.siteIcons = false;
});

describe('HistorySection site icons', () => {
  it('draws a letter and requests nothing from Google by default', () => {
    const { container } = render(<HistorySection />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.innerHTML).not.toContain('google.com');
    expect(container.querySelector('.history-avatar')?.textContent).toBe('E');
  });

  it('uses Google icons only when site icons are switched on', () => {
    state.siteIcons = true;
    const { container } = render(<HistorySection />);
    expect(container.querySelector('img')?.getAttribute('src')).toContain('google.com/s2/favicons');
  });
});
