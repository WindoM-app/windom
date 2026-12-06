import { fireEvent, render, screen, within } from '@testing-library/react';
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

/** The position picker is a popover on the pill's first button. */
const openPosition = () => fireEvent.click(screen.getByRole('button', { name: /content position/ }));

describe('TileControls position and direction', () => {
  it('is one pill of real, focusable buttons, with key hints in the tooltips', () => {
    setup();
    const pill = screen.getByRole('group', { name: 'Quote controls' });
    const buttons = within(pill).getAllByRole('button');
    expect(buttons).toHaveLength(4);
    for (const b of buttons) expect(b.getAttribute('tabindex')).toBeNull();
    expect(screen.getByRole('button', { name: 'Quote appearance' }).title).toBe('Appearance (A)');
    expect(screen.getByRole('button', { name: 'Remove Quote' }).title).toBe('Remove Quote (Delete)');
  });

  it('opens the nine spots as a popover and closes it with Escape, returning focus', () => {
    setup();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    const opener = screen.getByRole('button', { name: /content position/ });
    openPosition();
    expect(opener.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Content bottom, start' }));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('keys typed in a button stay there: they would move, centre or remove the tile', () => {
    setup();
    const above = vi.fn();
    document.addEventListener('keydown', above);
    for (const key of ['ArrowLeft', 'c', 'a', 'Delete'])
      fireEvent.keyDown(screen.getByRole('button', { name: 'Remove Quote' }), { key });
    document.removeEventListener('keydown', above);
    expect(above).not.toHaveBeenCalled();
  });

  it('is a radiogroup of nine, one checked at the item position', () => {
    setup();
    openPosition();
    expect(screen.getByRole('radiogroup', { name: /content position/ })).toBeTruthy();
    expect(screen.getAllByRole('radio')).toHaveLength(9);
    expect(screen.getByRole('radio', { name: 'Content bottom, start' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: 'Content centred' }).getAttribute('aria-checked')).toBe('false');
  });

  it('picks a spot by click', () => {
    const { onPosition } = setup();
    openPosition();
    fireEvent.click(screen.getByRole('radio', { name: 'Content top, end' }));
    expect(onPosition).toHaveBeenCalledWith({ h: 'end', v: 'start' });
  });

  it('moves with the arrow keys and focuses the new spot', () => {
    const { onPosition } = setup();
    openPosition();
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
