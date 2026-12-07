import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings, type Settings } from '../../../types/settings';
import { MAX_SAVED_TEMPLATES, captureTemplate } from '../../../lib/templates';

const update = vi.fn();
const updateMultiple = vi.fn();
let settings: Settings = defaultSettings;
vi.mock('../../../contexts/SettingsContext', () => ({
  useSettings: () => ({ settings, update, updateMultiple }),
  useSettingsSection: (s: keyof Settings) => settings[s],
}));

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));

const { TemplatesDialog } = await import('../TemplatesDialog');

HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
HTMLDialogElement.prototype.close = function () {
  this.open = false;
};

const builtIn = () => render(<TemplatesDialog onClose={() => undefined} />);
const mine = () => render(<TemplatesDialog onClose={() => undefined} initialView="mine" />);

beforeEach(() => {
  vi.clearAllMocks();
  settings = defaultSettings;
});

describe('Templates window, built in and mine', () => {
  it('applies a built-in template with its layout', () => {
    builtIn();
    fireEvent.click(screen.getByRole('button', { name: 'Apply Minimal' }));
    expect(updateMultiple).toHaveBeenCalledWith(
      expect.objectContaining({ layout: expect.objectContaining({ template: 'minimal' }) }),
    );
  });

  it('saves the current layout under a name, and deletes it', () => {
    const { rerender } = mine();
    fireEvent.change(screen.getByLabelText('Template name'), { target: { value: 'Work' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save current' }));
    const patch = update.mock.calls[0][1] as Settings['templates'];
    expect(update.mock.calls[0][0]).toBe('templates');
    expect(patch.saved).toHaveLength(1);
    expect(patch.saved[0].name).toBe('Work');

    settings = { ...defaultSettings, templates: { saved: patch.saved } };
    rerender(<TemplatesDialog onClose={() => undefined} initialView="mine" />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Work' }));
    expect(update).toHaveBeenLastCalledWith('templates', { saved: [] });
  });

  it('stops saving when there is no more room', () => {
    const one = captureTemplate(defaultSettings, 'T', 'mine-x');
    const saved = Array.from({ length: MAX_SAVED_TEMPLATES }, (_, n) => ({ ...one, id: `m${n}`, name: `T${n}` }));
    settings = { ...defaultSettings, templates: { saved } };
    mine();
    expect((screen.getByLabelText('Template name') as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/the most there is room for/)).toBeTruthy();
  });

  it('says that locks and groups on the current layout are replaced, and Undo brings them back', () => {
    const items = [
      { i: 'clock', x: 10, y: 4, w: 32, h: 10, lk: true },
      { i: 'quote', x: 10, y: 16, w: 16, h: 6, g: 'g1' },
      { i: 'focus', x: 30, y: 16, w: 16, h: 6, g: 'g1' },
    ];
    settings = { ...defaultSettings, layout: { ...defaultSettings.layout, items } as never };
    builtIn();
    fireEvent.click(screen.getByRole('button', { name: 'Apply Minimal' }));
    expect(screen.getByText(/Applied Minimal.*lock.*group.*replaced/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(updateMultiple).toHaveBeenLastCalledWith(
      expect.objectContaining({ layout: expect.objectContaining({ items }) }),
    );
  });

  it('adds nothing to the message when there were no locks or groups', () => {
    builtIn();
    fireEvent.click(screen.getByRole('button', { name: 'Apply Minimal' }));
    expect(screen.getByText('Applied Minimal')).toBeTruthy();
  });

  it('shows a visible status with Undo after applying, and the saved count', () => {
    mine();
    expect(screen.getByText('0 of 6 saved')).toBeTruthy();
    cleanup();
    builtIn();
    fireEvent.click(screen.getByRole('button', { name: 'Apply Minimal' }));
    expect(screen.getByText('Applied Minimal')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(updateMultiple).toHaveBeenCalledTimes(2);
  });

  it('suffixes a name that is already taken', () => {
    const one = captureTemplate(defaultSettings, 'Work', 'mine-x');
    settings = { ...defaultSettings, templates: { saved: [one] } };
    mine();
    fireEvent.change(screen.getByLabelText('Template name'), { target: { value: 'work' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save current' }));
    const patch = update.mock.calls[0][1] as Settings['templates'];
    expect(patch.saved.map((t) => t.name)).toEqual(['Work', 'work 2']);
  });

  it('renames a saved template, keeping names apart', () => {
    const one = captureTemplate(defaultSettings, 'Work', 'mine-1');
    const two = captureTemplate(defaultSettings, 'Home', 'mine-2');
    settings = { ...defaultSettings, templates: { saved: [one, two] } };
    mine();
    fireEvent.click(screen.getByRole('button', { name: 'Rename Home' }));
    const box = screen.getByLabelText('New name for Home');
    fireEvent.change(box, { target: { value: 'work' } });
    fireEvent.submit(box.closest('form')!);
    const patch = update.mock.calls[0][1] as Settings['templates'];
    expect(patch.saved.map((t) => t.name)).toEqual(['Work', 'work 2']);
  });

  it('Escape in the rename box cancels it and nothing is written', () => {
    settings = { ...defaultSettings, templates: { saved: [captureTemplate(defaultSettings, 'Work', 'mine-1')] } };
    mine();
    fireEvent.click(screen.getByRole('button', { name: 'Rename Work' }));
    expect(fireEvent.keyDown(screen.getByLabelText('New name for Work'), { key: 'Escape' })).toBe(false);
    expect(screen.queryByLabelText('New name for Work')).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });

  it('opens a larger preview before applying, listing what it turns off', () => {
    builtIn();
    fireEvent.click(screen.getByRole('button', { name: 'Preview Minimal' }));
    expect(screen.getByRole('heading', { name: 'Minimal' })).toBeTruthy();
    expect(screen.getByText(/Spotify controls/)).toBeTruthy();
    expect(updateMultiple).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Apply Minimal' }));
    expect(updateMultiple).toHaveBeenCalledTimes(1);
  });

  it('switches between its four views from the side list', () => {
    builtIn();
    const nav = screen.getByRole('navigation', { name: 'Templates' });
    const pressed = within(nav)
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-pressed'));
    expect(pressed).toEqual(['true', 'false', 'false', 'false']);
    fireEvent.click(within(nav).getByRole('button', { name: /My templates/ }));
    expect(screen.getByLabelText('Template name')).toBeTruthy();
  });

  it('closes from its close button', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(<TemplatesDialog onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close templates' }));
    vi.advanceTimersByTime(1000);
    expect(onClose).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
