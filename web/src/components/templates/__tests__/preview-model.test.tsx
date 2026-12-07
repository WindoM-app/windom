import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../../../types/settings';
import { TEMPLATES, captureTemplate } from '../../../lib/templates';
import { rectsPreview, templatePreview } from '../preview-model';
import { TemplatePreview } from '../TemplatePreview';

const ids = (m: { tiles: { id: string }[] }) => m.tiles.map((t) => t.id).sort();
const builtIn = (id: string) => {
  const t = TEMPLATES.find((x) => x.id === id)!;
  return templatePreview({ ...t, items: t.layout }, defaultSettings);
};

describe('templatePreview', () => {
  it('draws only what the template shows', () => {
    expect(ids(builtIn('minimal'))).toEqual(['clock']);
  });

  it('draws the extras a template leaves on, and its pinned widgets', () => {
    expect(ids(builtIn('productivity'))).toEqual(
      expect.arrayContaining(['clock', 'finance', 'spotify', 'search', 'todo', 'weather', 'links', 'focus']),
    );
    expect(ids(builtIn('productivity'))).not.toContain('quote');
  });

  it("carries the template's clock and each tile's own appearance", () => {
    const saved = captureTemplate(
      {
        ...defaultSettings,
        clock: { ...defaultSettings.clock, style: 'outline', color: '#ff0000' },
        layout: {
          ...defaultSettings.layout,
          items: [{ i: 'weather', x: 0, y: 0, w: 16, h: 4, ap: { s: 's', c: '#00ff00' } }],
        },
      },
      'Mine',
      'mine-1',
    );
    const model = templatePreview(saved, defaultSettings);
    expect(model.clock).toMatchObject({ style: 'outline', color: '#ff0000' });
    const weather = model.tiles.find((t) => t.id === 'weather')!;
    expect(weather.surface).toBe('s');
    expect(weather.style).toMatchObject({ '--ap-c': '#00ff00' });
  });

  it('gives an unstyled tile the surface its widget has on the page', () => {
    const tiles = builtIn('dashboard').tiles;
    expect(tiles.find((t) => t.id === 'weather')!.surface).toBe('g');
    expect(tiles.find((t) => t.id === 'clock')!.surface).toBe('c');
  });

  it('draws a summary from its rects and ignores a widget it does not know', () => {
    const model = rectsPreview(
      [
        { i: 'clock', x: 0, y: 0, w: 32, h: 18 },
        { i: 'hologram', x: 0, y: 0, w: 4, h: 4 },
      ],
      defaultSettings,
    );
    expect(ids(model)).toEqual(['clock']);
    expect(model.tiles[0]!.box).toEqual({ left: '0%', top: '0%', width: '50%', height: '50%' });
  });
});

describe('TemplatePreview', () => {
  it('draws recognisable widgets under one name for a screen reader', () => {
    render(<TemplatePreview model={builtIn('productivity')} label="Preview of Productivity" />);
    const picture = screen.getByRole('img', { name: 'Preview of Productivity' });
    expect(picture.querySelector('.tpl-w-clock')?.textContent).toContain('10:24');
    expect(picture.querySelector('.tpl-w-todo')?.textContent).toContain('Tasks');
    expect(picture.querySelectorAll('a, button, input')).toHaveLength(0);
  });
});
