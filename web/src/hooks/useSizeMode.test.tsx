import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { SizeMode } from '../lib/grid-engine/modes';
import { useSizeMode } from './useSizeMode';

function mount(pin?: SizeMode) {
  const box = document.createElement('div');
  const button = document.createElement('button');
  box.appendChild(button);
  document.body.appendChild(box);
  const hook = renderHook(() => useSizeMode({ pin }));
  // The hook's ref is the box: give it one, as React would.
  (hook.result.current.props.ref as { current: HTMLDivElement | null }).current = box;
  return { box, button, ...hook };
}
const ev = (target: Element, pointerType = 'mouse') =>
  ({ pointerType, target, currentTarget: target, relatedTarget: null }) as never;

afterEach(() => {
  document.body.innerHTML = '';
});

describe('useSizeMode', () => {
  it('rests, then hovers with a mouse, but not with a touch', () => {
    const { box, result } = mount();
    expect(result.current.mode).toBe('rest');
    expect(result.current.props['data-mode']).toBe('rest');
    act(() => result.current.props.onPointerEnter(ev(box, 'touch')));
    expect(result.current.mode).toBe('rest');
    act(() => result.current.props.onPointerEnter(ev(box)));
    expect(result.current.mode).toBe('hover');
    act(() => result.current.props.onPointerLeave());
    expect(result.current.mode).toBe('rest');
  });

  it('a click on the background opens, a click on a control does not, and a second click closes', () => {
    const { box, button, result } = mount();
    act(() => result.current.props.onClick(ev(button)));
    expect(result.current.mode).toBe('rest');
    act(() => result.current.props.onClick(ev(box)));
    expect(result.current.mode).toBe('open');
    expect(result.current.props['aria-expanded']).toBe(true);
    act(() => result.current.props.onClick(ev(box)));
    expect(result.current.mode).toBe('rest');
  });

  it('Escape and a press outside close it', () => {
    const { box, result } = mount();
    act(() => result.current.props.onClick(ev(box)));
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(result.current.mode).toBe('rest');
    act(() => result.current.props.onClick(ev(box)));
    act(() => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(result.current.mode).toBe('rest');
  });

  it('a pinned mode holds whatever the pointer does', () => {
    const { box, result } = mount('open');
    expect(result.current.mode).toBe('open');
    act(() => result.current.props.onPointerEnter(ev(box)));
    expect(result.current.mode).toBe('open');
  });
});
