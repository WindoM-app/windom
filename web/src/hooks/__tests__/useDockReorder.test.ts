import { act, renderHook } from '@testing-library/react';
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOLD_MS, useDockReorder } from '../useDockReorder';

/** A document-level pointer event, as the browser dispatches it. */
function pointer(type: string, x: number, y: number, pointerId = 1) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { clientX: x, clientY: y, pointerId });
  act(() => {
    document.dispatchEvent(event);
  });
  return event;
}

/** What React hands the icon's onPointerDown. */
function down(over: Partial<{ button: number; isPrimary: boolean; x: number; y: number; target: Element }> = {}) {
  const target = over.target ?? document.createElement('button');
  return {
    button: over.button ?? 0,
    isPrimary: over.isPrimary ?? true,
    clientX: over.x ?? 100,
    clientY: over.y ?? 100,
    pointerId: 1,
    target,
  } as unknown as React.PointerEvent<HTMLElement>;
}

function setup({ editing = false, count = 4, slot = null as number | null } = {}) {
  const onEnterEdit = vi.fn();
  const onDrop = vi.fn();
  const slotAt = vi.fn((_x: number, _y: number) => slot);
  const hook = renderHook(
    (props: { editing: boolean }) => useDockReorder({ count, editing: props.editing, onEnterEdit, onDrop, slotAt }),
    { initialProps: { editing } },
  );
  const press = (index: number, over?: Parameters<typeof down>[0]) =>
    act(() => hook.result.current.pressIcon(index)(down(over)));
  return { ...hook, onEnterEdit, onDrop, slotAt, press };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('outside edit mode', () => {
  it('lifts an icon held for HOLD_MS, starts editing, and drops it where it was dragged', () => {
    const { result, onEnterEdit, onDrop, slotAt, press } = setup({ slot: 3 });
    press(1);
    act(() => vi.advanceTimersByTime(HOLD_MS - 1));
    expect(result.current.order).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(onEnterEdit).toHaveBeenCalledTimes(1);
    expect(result.current.order).toEqual([0, 1, 2, 3]);
    expect(result.current.ghost).toEqual({ index: 1, x: 100, y: 100 });
    expect(result.current.swallowClick()).toBe(true);

    const move = pointer('pointermove', 140, 105);
    expect(move.defaultPrevented).toBe(true);
    expect(slotAt).toHaveBeenCalledWith(140, 105);
    expect(result.current.ghost).toEqual({ index: 1, x: 140, y: 105 });
    expect(result.current.order).toEqual([0, 2, 3, 1]);

    pointer('pointerup', 140, 105);
    expect(onDrop).toHaveBeenCalledWith(1, 3);
    expect(result.current.order).toBeNull();
    expect(result.current.ghost).toBeNull();
    // The click after the drop is swallowed, the next one is not.
    expect(result.current.swallowClick()).toBe(true);
    act(() => vi.advanceTimersByTime(0));
    expect(result.current.swallowClick()).toBe(false);
  });

  it('treats a press that moves past the slop before the hold as a click', () => {
    const { result, onEnterEdit, press } = setup();
    press(0);
    pointer('pointermove', 106, 100);
    act(() => vi.advanceTimersByTime(HOLD_MS));
    // 6 px is still a hold.
    expect(result.current.order).toEqual([0, 1, 2, 3]);

    press(0);
    pointer('pointermove', 105, 105);
    act(() => vi.advanceTimersByTime(HOLD_MS));
    expect(onEnterEdit).toHaveBeenCalledTimes(1);
    expect(result.current.order).toBeNull();
    expect(result.current.swallowClick()).toBe(true);
  });

  it('a quick click neither lifts, drops nor swallows', () => {
    const { result, onDrop, press } = setup();
    press(2);
    pointer('pointerup', 100, 100);
    act(() => vi.advanceTimersByTime(HOLD_MS));
    expect(onDrop).not.toHaveBeenCalled();
    expect(result.current.order).toBeNull();
    expect(result.current.swallowClick()).toBe(false);
  });

  it('ignores other buttons, secondary pointers and presses on the item menu', () => {
    const { result, press } = setup();
    const menu = document.createElement('div');
    menu.className = 'dock-item-menu';
    const inMenu = document.createElement('span');
    menu.appendChild(inMenu);
    press(0, { button: 2 });
    press(0, { isPrimary: false });
    press(0, { target: inMenu });
    act(() => vi.advanceTimersByTime(HOLD_MS));
    expect(result.current.order).toBeNull();
  });
});

describe('in edit mode', () => {
  it('starts a drag as soon as the pointer moves, without asking to edit again', () => {
    const { result, onEnterEdit, onDrop, press } = setup({ editing: true, slot: 0 });
    press(2);
    act(() => vi.advanceTimersByTime(HOLD_MS));
    expect(result.current.order).toBeNull();

    pointer('pointermove', 103, 100);
    expect(result.current.order).toBeNull();
    pointer('pointermove', 90, 100);
    expect(onEnterEdit).not.toHaveBeenCalled();
    expect(result.current.ghost).toEqual({ index: 2, x: 90, y: 100 });
    expect(result.current.order).toEqual([2, 0, 1, 3]);
    pointer('pointerup', 90, 100);
    expect(onDrop).toHaveBeenCalledWith(2, 0);
  });

  it('keeps the order while the pointer is over no slot or the same slot', () => {
    const { result, slotAt, press } = setup({ editing: true, slot: null });
    press(1);
    pointer('pointermove', 120, 100);
    expect(result.current.order).toEqual([0, 1, 2, 3]);
    slotAt.mockReturnValue(1);
    pointer('pointermove', 125, 100);
    expect(result.current.order).toEqual([0, 1, 2, 3]);
  });

  it('a drop with the icon still in place reports it at its own position', () => {
    const { onDrop, press } = setup({ editing: true, slot: null });
    press(1);
    pointer('pointermove', 120, 100);
    pointer('pointerup', 120, 100);
    expect(onDrop).toHaveBeenCalledWith(1, 1);
  });
});

describe('ending a drag', () => {
  it('ignores events from another pointer', () => {
    const { result, onDrop, press } = setup({ editing: true, slot: 3 });
    press(0);
    pointer('pointermove', 150, 100, 2);
    expect(result.current.order).toBeNull();
    pointer('pointermove', 150, 100);
    pointer('pointerup', 150, 100, 2);
    pointer('pointercancel', 150, 100, 2);
    expect(result.current.order).toEqual([1, 2, 3, 0]);
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('a cancelled pointer drops nothing', () => {
    const { result, onDrop, press } = setup({ editing: true, slot: 3 });
    press(0);
    pointer('pointermove', 150, 100);
    pointer('pointercancel', 150, 100);
    expect(result.current.order).toBeNull();
    pointer('pointerup', 150, 100);
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('Escape puts a lifted icon back, and is kept from others', () => {
    const { result, onDrop, press } = setup({ editing: true, slot: 3 });
    press(0);
    pointer('pointermove', 150, 100);
    const outer = vi.fn();
    window.addEventListener('keydown', outer);
    const other = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true });
    act(() => {
      document.body.dispatchEvent(other);
    });
    expect(result.current.order).not.toBeNull();
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(result.current.order).toBeNull();
    expect(result.current.ghost).toBeNull();
    expect(outer).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', outer);
    pointer('pointerup', 150, 100);
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('Escape before anything is lifted is left alone', () => {
    const { press } = setup();
    press(0);
    const outer = vi.fn();
    window.addEventListener('keydown', outer);
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(outer).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', outer);
  });

  it('a new press abandons the pending hold of the last one', () => {
    const { result, press } = setup();
    press(0);
    act(() => vi.advanceTimersByTime(HOLD_MS - 10));
    press(2);
    act(() => vi.advanceTimersByTime(HOLD_MS - 5));
    expect(result.current.order).toBeNull();
    act(() => vi.advanceTimersByTime(5));
    expect(result.current.ghost?.index).toBe(2);
  });

  it('unmounting clears a pending hold and the listeners', () => {
    const { result, onEnterEdit, press, unmount } = setup();
    press(0);
    unmount();
    act(() => vi.advanceTimersByTime(HOLD_MS));
    expect(onEnterEdit).not.toHaveBeenCalled();
    expect(result.current.order).toBeNull();
  });
});
