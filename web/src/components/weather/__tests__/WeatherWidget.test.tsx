import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SETTINGS_EVENT } from '../../../lib/settings-events';

vi.mock('../../../hooks/useWeather', () => ({
  useWeather: () => ({ status: 'placeholder', message: 'Set your city', needsLocation: true }),
}));
vi.mock('../../../hooks/useLiquidGlass', () => ({ useLiquidGlass: () => ({ current: null }) }));
vi.mock('../../../contexts/SettingsContext', () => ({
  useSettings: () => ({ settings: { weather: { show: true, unit: 'C' } } }),
}));

const { WeatherWidget } = await import('../WeatherWidget');

describe('WeatherWidget without a location', () => {
  it('says "Set your city" and opens the weather settings', () => {
    const opened = vi.fn();
    document.addEventListener(SETTINGS_EVENT.OPEN_WEATHER, opened);
    render(<WeatherWidget />);
    const button = screen.getByRole('button', { name: 'Set your city for the weather' });
    expect(button.textContent).toContain('Set your city');
    // Shown without hovering, not only as a reveal.
    expect(button.closest('.weather-widget')?.classList.contains('weather-widget--open')).toBe(true);
    fireEvent.click(button);
    expect(opened).toHaveBeenCalled();
    document.removeEventListener(SETTINGS_EVENT.OPEN_WEATHER, opened);
  });
});
