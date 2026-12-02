import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultLayout, gridShape, layoutFor } from '../../../lib/dashboard-grid';

// The widgets themselves are not under test here.
vi.mock('../widget-content', () => ({
  WIDGET_CONTENT: new Proxy({}, { get: () => () => null }),
}));
vi.mock('../../../hooks/useLiquidGlass', () => ({ remeasureGlass: vi.fn() }));

const { LayoutEditor } = await import('../LayoutEditor');

const shape = gridShape(1280, 800);
const layout = layoutFor(defaultLayout, shape);

function setup() {
  const onSave = vi.fn();
  const onDone = vi.fn();
  render(<LayoutEditor shape={shape} layout={layout} width={1280} onSave={onSave} onDone={onDone} />);
  return { onSave, onDone };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('LayoutEditor', () => {
  it('moves a widget with the arrow keys, says where it went, and saves after a pause', () => {
    const { onSave } = setup();
    fireEvent.keyDown(screen.getByLabelText(/^Quote:/), { key: 'ArrowRight' });
    expect(screen.getByRole('status').textContent).toBe('Quote: column 10, row 16, 16 by 3');
    expect(onSave).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1000));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0].items).toContainEqual({ i: 'quote', x: 9, y: 15, w: 16, h: 3 });
  });

  it('refuses a move onto two widgets and says so', () => {
    setup();
    // The weather widget's right edge meets the links widget's left edge after 1 step.
    const weather = screen.getByLabelText(/^Weather:/);
    fireEvent.keyDown(weather, { key: 'ArrowRight', shiftKey: true });
    fireEvent.keyDown(weather, { key: 'ArrowRight', shiftKey: true });
    expect(screen.getByRole('status').textContent).toBe('Weather cannot go further');
  });

  it('undoes, resets, and saves straight away on Done or Escape', () => {
    const { onSave, onDone } = setup();
    fireEvent.keyDown(screen.getByLabelText(/^Quote:/), { key: 'ArrowRight' });
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByLabelText(/^Quote:/).getAttribute('aria-label')).toMatch(/column 9, row 16/);
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onDone).toHaveBeenCalled();
    expect(onSave).toHaveBeenLastCalledWith({ items: defaultLayout.items, pinned: [] });
  });

  it('adds a sidebar section from the tray, focuses it, and removes it with Delete', () => {
    const { onSave } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Add a widget' }));
    fireEvent.click(screen.getByRole('button', { name: /^Tasks/ }));
    act(() => vi.advanceTimersByTime(0));
    const tile = screen.getByLabelText(/^Tasks:/);
    expect(document.activeElement).toBe(tile);
    expect(screen.getByRole('status').textContent).toMatch(/^Tasks: column 25, row 4, 8 by 7\. Added$/);
    act(() => vi.advanceTimersByTime(1000));
    expect(onSave.mock.lastCall?.[0].pinned).toEqual(['todo']);

    fireEvent.keyDown(tile, { key: 'Delete' });
    expect(screen.queryByLabelText(/^Tasks:/)).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Tasks removed, back in the sidebar');
  });

  it('does not remove core widgets', () => {
    setup();
    fireEvent.keyDown(screen.getByLabelText(/^Quote:/), { key: 'Delete' });
    expect(screen.getByLabelText(/^Quote:/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove Quote' })).toBeNull();
  });
});
