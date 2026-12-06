import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings, type Settings } from '../../../../types/settings';
import { MAX_SAVED_TEMPLATES, captureTemplate } from '../../../../lib/templates';

const update = vi.fn();
const updateMultiple = vi.fn();
let settings: Settings = defaultSettings;
vi.mock('../../../../contexts/SettingsContext', () => ({
  useSettings: () => ({ settings, update, updateMultiple }),
  useSettingsSection: (s: keyof Settings) => settings[s],
}));

const { TemplatesGallery } = await import('../TemplatesGallery');

beforeEach(() => {
  vi.clearAllMocks();
  settings = defaultSettings;
  Element.prototype.scrollIntoView = vi.fn();
});

describe('TemplatesGallery', () => {
  it('applies a built-in template with its layout', () => {
    render(<TemplatesGallery />);
    fireEvent.click(screen.getByRole('button', { name: 'Apply Minimal' }));
    expect(updateMultiple).toHaveBeenCalledWith(
      expect.objectContaining({ layout: expect.objectContaining({ template: 'minimal' }) }),
    );
  });

  it('saves the current layout under a name, and deletes it', () => {
    const { rerender } = render(<TemplatesGallery />);
    fireEvent.change(screen.getByLabelText('Template name'), { target: { value: 'Work' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save current' }));
    const patch = update.mock.calls[0][1] as Settings['templates'];
    expect(update.mock.calls[0][0]).toBe('templates');
    expect(patch.saved).toHaveLength(1);
    expect(patch.saved[0].name).toBe('Work');

    settings = { ...defaultSettings, templates: { saved: patch.saved } };
    rerender(<TemplatesGallery />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Work' }));
    expect(update).toHaveBeenLastCalledWith('templates', { saved: [] });
  });

  it('stops saving when there is no more room', () => {
    const one = captureTemplate(defaultSettings, 'T', 'mine-x');
    const saved = Array.from({ length: MAX_SAVED_TEMPLATES }, (_, n) => ({ ...one, id: `m${n}`, name: `T${n}` }));
    settings = { ...defaultSettings, templates: { saved } };
    render(<TemplatesGallery />);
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
    render(<TemplatesGallery />);
    fireEvent.click(screen.getByRole('button', { name: 'Apply Minimal' }));
    expect(screen.getByText(/Applied Minimal.*lock.*group.*replaced/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(updateMultiple).toHaveBeenLastCalledWith(
      expect.objectContaining({ layout: expect.objectContaining({ items }) }),
    );
  });

  it('adds nothing to the message when there were no locks or groups', () => {
    render(<TemplatesGallery />);
    fireEvent.click(screen.getByRole('button', { name: 'Apply Minimal' }));
    expect(screen.getByText('Applied Minimal')).toBeTruthy();
  });

  it('shows a visible status with Undo after applying, and the saved count', () => {
    render(<TemplatesGallery />);
    expect(screen.getByText('0 of 6 saved')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Apply Minimal' }));
    expect(screen.getByText('Applied Minimal')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(updateMultiple).toHaveBeenCalledTimes(2);
  });

  it('suffixes a name that is already taken', () => {
    const one = captureTemplate(defaultSettings, 'Work', 'mine-x');
    settings = { ...defaultSettings, templates: { saved: [one] } };
    render(<TemplatesGallery />);
    fireEvent.change(screen.getByLabelText('Template name'), { target: { value: 'work' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save current' }));
    const patch = update.mock.calls[0][1] as Settings['templates'];
    expect(patch.saved.map((t) => t.name)).toEqual(['Work', 'work 2']);
  });
});
