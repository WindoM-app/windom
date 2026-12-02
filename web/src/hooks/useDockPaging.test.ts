import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useDockPaging, DOCK_ROW_HEIGHT } from './useDockPaging';

function setup(rows: number, editing = false) {
  const el = document.createElement('div');
  el.scrollTo = vi.fn() as never;
  const rowsRef = { current: el };
  const editingRef = { current: editing };
  const hook = renderHook(() => useDockPaging(rowsRef, rows, editingRef));
  const wheel = (deltaY: number) => {
    const event = new WheelEvent('wheel', { deltaY, cancelable: true });
    act(() => void el.dispatchEvent(event));
    return event;
  };
  return { ...hook, el, editingRef, wheel };
}

describe('useDockPaging', () => {
  it('moves exactly one row per wheel notch, within the rows there are', () => {
    const { result, el, wheel } = setup(3);
    expect(wheel(120).defaultPrevented).toBe(true);
    expect(result.current.activeRow).toBe(1);
    wheel(500);
    wheel(500);
    expect(result.current.activeRow).toBe(2);
    expect(el.scrollTo).toHaveBeenLastCalledWith({ top: 2 * DOCK_ROW_HEIGHT, behavior: 'smooth' });
    wheel(-1);
    wheel(-1);
    wheel(-1);
    expect(result.current.activeRow).toBe(0);
  });

  it('leaves the wheel alone in edit mode', () => {
    const { result, wheel } = setup(3, true);
    expect(wheel(120).defaultPrevented).toBe(false);
    expect(result.current.activeRow).toBe(0);
  });

  it('follows the scroll position', () => {
    const { result, el } = setup(3);
    el.scrollTop = DOCK_ROW_HEIGHT * 2 - 5;
    act(() => void el.dispatchEvent(new Event('scroll')));
    expect(result.current.activeRow).toBe(2);
  });

  it('scrolls to a row without smooth motion when reduced motion is asked for', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const { result, el } = setup(3);
    result.current.scrollToRow(1);
    expect(el.scrollTo).toHaveBeenCalledWith({ top: DOCK_ROW_HEIGHT, behavior: 'auto' });
    vi.unstubAllGlobals();
  });
});
