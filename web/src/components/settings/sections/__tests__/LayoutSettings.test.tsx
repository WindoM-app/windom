import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings } from '../../../../types/settings';
import type { HiddenReason } from '../../../../lib/widget-visibility';
import type { WidgetId } from '../../../../lib/dashboard-grid';

const update = vi.fn();
const hide = vi.fn();
const show = vi.fn();
let hidden = new Map<WidgetId, HiddenReason>();

vi.mock('../../../../contexts/SettingsContext', () => ({
  useSettings: () => ({ settings: defaultSettings, update }),
}));
vi.mock('../../../../hooks/useWidgetVisibility', () => ({
  useWidgetVisibility: () => ({ hidden, hide, show }),
}));

const { LayoutSettings } = await import('../LayoutSettings');

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  hidden = new Map();
});

const toggle = (name: string) => screen.getByRole('checkbox', { name: new RegExp(`^${name}`) });

describe('LayoutSettings', () => {
  it('switches a shown widget off through the same hide as the grid', () => {
    render(<LayoutSettings />);
    const quote = toggle('Quote') as HTMLInputElement;
    expect(quote.checked).toBe(true);
    fireEvent.click(quote);
    expect(hide).toHaveBeenCalledWith('quote');
  });

  it('shows why a widget is hidden, and switching it on asks for it with that reason', () => {
    hidden = new Map<WidgetId, HiddenReason>([['finance', 'setup']]);
    render(<LayoutSettings />);
    const finance = toggle('Finance') as HTMLInputElement;
    expect(finance.checked).toBe(false);
    expect(screen.getByText('Set it up first')).toBeTruthy();
    fireEvent.click(finance);
    expect(show).toHaveBeenCalledWith('finance', 'setup');
  });

  it('does not list the clock, which always shows', () => {
    render(<LayoutSettings />);
    expect(screen.queryByRole('checkbox', { name: /Clock/ })).toBeNull();
  });

  it('opens edit mode from Arrange widgets', () => {
    const edit = vi.fn();
    document.addEventListener('edit-layout', edit);
    render(<LayoutSettings />);
    fireEvent.click(screen.getByRole('button', { name: 'Arrange widgets' }));
    expect(edit).toHaveBeenCalled();
    document.removeEventListener('edit-layout', edit);
  });

  it('opens the templates window from one button, closing settings first', () => {
    const seen: string[] = [];
    const close = () => seen.push('close');
    const open = () => seen.push('open');
    document.addEventListener('close-settings', close);
    document.addEventListener('open-templates', open);
    render(<LayoutSettings />);
    fireEvent.click(screen.getByRole('button', { name: 'Browse templates' }));
    expect(seen).toEqual(['close', 'open']);
    document.removeEventListener('close-settings', close);
    document.removeEventListener('open-templates', open);
  });
});
