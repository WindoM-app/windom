import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useLayoutDraft } from './useLayoutDraft';
import type { GridItem } from '../lib/dashboard-grid';

const at = (x: number): GridItem[] => [{ i: 'clock', x, y: 0, w: 4, h: 2 }];

afterEach(() => vi.useRealTimers());

function setup() {
  vi.useFakeTimers();
  const onSave = vi.fn();
  const hook = renderHook(() => useLayoutDraft(at(0), onSave));
  return { ...hook, onSave };
}

describe('useLayoutDraft', () => {
  it('applies a change, says it, and saves once changes pause', () => {
    const { result, onSave } = setup();
    act(() => result.current.commit(at(1), 'moved'));
    act(() => result.current.commit(at(2), 'moved again'));
    expect(result.current.draft).toEqual(at(2));
    expect(result.current.message).toBe('moved again');
    act(() => void vi.advanceTimersByTime(799));
    expect(onSave).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(onSave).toHaveBeenCalledExactlyOnceWith(at(2), expect.any(Set));
  });

  it('undoes step by step, and saves the undone layout', () => {
    const { result, onSave } = setup();
    expect(result.current.canUndo).toBe(false);
    act(() => result.current.commit(at(1), ''));
    act(() => result.current.commit(at(2), ''));
    act(() => result.current.undo());
    expect(result.current.draft).toEqual(at(1));
    expect(result.current.message).toBe('Undone');
    act(() => result.current.undo());
    expect(result.current.draft).toEqual(at(0));
    expect(result.current.canUndo).toBe(false);
    act(() => void vi.runAllTimers());
    expect(onSave).toHaveBeenLastCalledWith(at(0), expect.any(Set));
  });

  it('keeps the draft on a refusal and flips so the grid takes it back', () => {
    const { result } = setup();
    const before = result.current.flip;
    act(() => result.current.commit(null, 'cannot go there'));
    expect(result.current.draft).toEqual(at(0));
    expect(result.current.message).toBe('cannot go there');
    expect(result.current.flip).toBe(!before);
    expect(result.current.canUndo).toBe(false);
  });

  it('keeps 50 undo steps', () => {
    const { result } = setup();
    for (let x = 1; x <= 60; x++) act(() => result.current.commit(at(x), ''));
    for (let i = 0; i < 50; i++) act(() => result.current.undo());
    expect(result.current.draft).toEqual(at(10));
    expect(result.current.canUndo).toBe(false);
  });

  it('saves a pending change at once on flush and on unmount', () => {
    const { result, onSave, unmount } = setup();
    act(() => result.current.commit(at(1), ''));
    act(() => result.current.flush());
    expect(onSave).toHaveBeenCalledExactlyOnceWith(at(1), expect.any(Set));
    act(() => result.current.commit(at(2), ''));
    unmount();
    expect(onSave).toHaveBeenLastCalledWith(at(2), expect.any(Set));
    expect(onSave).toHaveBeenCalledTimes(2);
  });

  it('saves a change still waiting when the page is closed or reloaded', () => {
    const onSave = vi.fn();
    const { result } = renderHook(() => useLayoutDraft(at(0), onSave));
    act(() => result.current.commit(at(1), 'moved'));
    act(() => void window.dispatchEvent(new Event('pagehide')));
    expect(onSave).toHaveBeenCalledExactlyOnceWith(at(1), expect.any(Set));
  });
});
