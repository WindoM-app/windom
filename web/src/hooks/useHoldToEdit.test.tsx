import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LAYOUT_EVENT } from '../lib/settings-events';
import { HOLD_MS, useHoldToEdit } from './useHoldToEdit';

const clicked = vi.fn();
const edit = vi.fn();

function Page({ active = true }: { active?: boolean }) {
  const hold = useHoldToEdit(active);
  return (
    <main {...hold}>
      <div className="grid-tile">
        <p onClick={clicked}>widget</p>
        <button type="button">control</button>
      </div>
      <p>ground</p>
    </main>
  );
}

const press = (text: string) => fireEvent.pointerDown(screen.getByText(text), { button: 0, clientX: 5, clientY: 5 });
const wait = (ms = HOLD_MS) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  document.addEventListener(LAYOUT_EVENT.EDIT, edit);
});
afterEach(() => {
  document.removeEventListener(LAYOUT_EVENT.EDIT, edit);
  vi.useRealTimers();
});

describe('useHoldToEdit', () => {
  it('starts edit mode after a hold on a widget, and the release does not click it', () => {
    render(<Page />);
    press('widget');
    wait(HOLD_MS - 1);
    expect(edit).not.toHaveBeenCalled();
    wait(1);
    expect(edit).toHaveBeenCalledTimes(1);
    fireEvent.pointerUp(screen.getByText('widget'));
    fireEvent.click(screen.getByText('widget'));
    expect(clicked).not.toHaveBeenCalled();
    wait(1);
    fireEvent.click(screen.getByText('widget'));
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it('is cancelled by an early release or by moving away', () => {
    render(<Page />);
    press('widget');
    fireEvent.pointerUp(screen.getByText('widget'));
    wait();
    press('widget');
    fireEvent.pointerMove(screen.getByText('widget'), { clientX: 40, clientY: 5 });
    wait();
    expect(edit).not.toHaveBeenCalled();
  });

  it('leaves controls, empty ground and edit mode itself alone', () => {
    const { rerender } = render(<Page />);
    press('control');
    wait();
    press('ground');
    wait();
    rerender(<Page active={false} />);
    press('widget');
    wait();
    expect(edit).not.toHaveBeenCalled();
  });
});
