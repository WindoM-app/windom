import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { GridItem } from '../../../lib/dashboard-grid';
import { TileControls } from '../TileControls';

const item: GridItem = { i: 'quote', x: 0, y: 0, w: 16, h: 6, a: 'start', va: 'end' };

function setup(g: GridItem = item) {
  const onPosition = vi.fn();
  const onDirection = vi.fn();
  render(
    <TileControls
      item={g}
      onPosition={onPosition}
      onDirection={onDirection}
      onAppearance={vi.fn()}
      onRemove={vi.fn()}
    />,
  );
  return { onPosition, onDirection };
}

describe('TileControls position and direction', () => {
  it('is a radiogroup of nine, one checked at the item position', () => {
    setup();
    expect(screen.getByRole('radiogroup', { name: /content position/ })).toBeTruthy();
    expect(screen.getAllByRole('radio')).toHaveLength(9);
    expect(screen.getByRole('radio', { name: 'Content bottom, start' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: 'Content centred' }).getAttribute('aria-checked')).toBe('false');
  });

  it('picks a spot by click', () => {
    const { onPosition } = setup();
    fireEvent.click(screen.getByRole('radio', { name: 'Content top, end' }));
    expect(onPosition).toHaveBeenCalledWith({ h: 'end', v: 'start' });
  });

  it('moves with the arrow keys and focuses the new spot', () => {
    const { onPosition } = setup();
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Content bottom, start' }), { key: 'ArrowUp' });
    expect(onPosition).toHaveBeenCalledWith({ h: 'start', v: 'center' });
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Content middle, start' }));
  });

  it('toggles the direction', () => {
    const { onDirection } = setup();
    const toggle = screen.getByRole('button', { name: 'Quote content in a row' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(onDirection).toHaveBeenCalledWith('row');
  });

  it('shows a row as pressed and offers the column back', () => {
    const { onDirection } = setup({ ...item, d: 'row' });
    const toggle = screen.getByRole('button', { name: 'Quote content in a row' });
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(toggle);
    expect(onDirection).toHaveBeenCalledWith('col');
  });
});
