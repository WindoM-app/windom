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
  vi.spyOn(window, 'confirm').mockReturnValue(true);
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
    const patch = update.mock.calls[0][1] as Settings['layout'];
    expect(update.mock.calls[0][0]).toBe('layout');
    expect(patch.saved).toHaveLength(1);
    expect(patch.saved[0].name).toBe('Work');

    settings = { ...defaultSettings, layout: { ...defaultSettings.layout, saved: patch.saved } };
    rerender(<TemplatesGallery />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Work' }));
    expect(update).toHaveBeenLastCalledWith('layout', { saved: [] });
  });

  it('stops saving when there is no more room', () => {
    const one = captureTemplate(defaultSettings, 'T', 'mine-x');
    const saved = Array.from({ length: MAX_SAVED_TEMPLATES }, (_, n) => ({ ...one, id: `m${n}`, name: `T${n}` }));
    settings = { ...defaultSettings, layout: { ...defaultSettings.layout, saved } };
    render(<TemplatesGallery />);
    expect((screen.getByLabelText('Template name') as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/the most there is room for/)).toBeTruthy();
  });
});
