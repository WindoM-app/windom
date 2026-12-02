import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuickLink } from '../../types/settings';
import { moveItem } from '../../lib/quick-links';
import { DockBar } from './DockBar';
import { HOLD_MS } from '../../hooks/useDockReorder';

vi.mock('../../contexts/SettingsContext', () => ({
  useSettings: () => ({ settings: { widgets: { showLinks: true } } }),
}));

// A real, stateful links list so moves, deletes and undo show up in the dock.
const saved: { current: QuickLink[] } = { current: [] };
vi.mock('../../hooks/useLinks', () => ({
  useLinks: () => {
    const [links, setState] = useState<QuickLink[]>(saved.current);
    const set = (next: QuickLink[]) => {
      saved.current = next;
      setState(next);
    };
    return {
      links,
      addLink: (l: QuickLink) => set([...links, l]),
      removeLink: (i: number) => set(links.filter((_, j) => j !== i)),
      updateLink: (i: number, l: QuickLink) => set(links.map((x, j) => (j === i ? l : x))),
      moveLink: (from: number, to: number) => set(moveItem(links, from, to)),
      insertLink: (i: number, l: QuickLink) => set([...links.slice(0, i), l, ...links.slice(i)]),
    };
  },
}));

const link = (name: string): QuickLink => ({ name, url: `https://${name.toLowerCase()}.example.com`, icon: '' });
const names = () => saved.current.map((l) => l.name);
const icon = (name: string) => screen.getByRole('link', { name: new RegExp(`^${name}`) });
const menuItem = (name: string) => screen.getByRole('menuitem', { name });

function openMenu(name: string) {
  fireEvent.click(screen.getByRole('button', { name: `Options for ${name}` }));
}

// jsdom hides [popover] but has no showPopover/hidePopover: a minimal stand-in.
function toggle(el: HTMLElement, open: boolean) {
  el.style.display = open ? 'block' : '';
  el.dispatchEvent(Object.assign(new Event('toggle'), { newState: open ? 'open' : 'closed' }));
}
beforeEach(() => {
  saved.current = [link('Mail'), link('News'), link('Docs')];
  HTMLElement.prototype.showPopover = function (this: HTMLElement) {
    toggle(this, true);
  };
  HTMLElement.prototype.hidePopover = function (this: HTMLElement) {
    toggle(this, false);
  };
});
afterEach(() => vi.useRealTimers());

describe('DockBar options menu', () => {
  it('replaces the remove badge with an options button per link', () => {
    render(<DockBar />);
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Options for/ })).toHaveLength(3);
  });

  it('moves a link left and right, disabling the move at each end', () => {
    render(<DockBar />);
    openMenu('Mail');
    expect(menuItem('Move left').getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(menuItem('Move right'));
    expect(names()).toEqual(['News', 'Mail', 'Docs']);
    expect(screen.getByRole('status').textContent).toBe('Mail, position 2 of 3');
    openMenu('Docs');
    expect(menuItem('Move right').getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(menuItem('Move right'));
    expect(names()).toEqual(['News', 'Mail', 'Docs']);
  });

  it('deletes with an undo that puts the link back in its place', () => {
    render(<DockBar />);
    openMenu('News');
    fireEvent.click(menuItem('Delete'));
    expect(names()).toEqual(['Mail', 'Docs']);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(names()).toEqual(['Mail', 'News', 'Docs']);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('edits a link in the dock form, prefilled', () => {
    render(<DockBar />);
    openMenu('Docs');
    fireEvent.click(menuItem('Edit'));
    const form = screen.getByRole('form', { name: 'Edit link' });
    expect((screen.getByLabelText('Link name') as HTMLInputElement).value).toBe('Docs');
    fireEvent.change(screen.getByLabelText('Link URL'), { target: { value: 'docs.example.org' } });
    fireEvent.submit(form);
    expect(saved.current[2]).toEqual({ name: 'Docs', url: 'https://docs.example.org', icon: '' });
  });
});

describe('DockBar edit mode', () => {
  it('enters from the menu, moves the focused link with the arrow keys, and Done leaves', () => {
    render(<DockBar />);
    openMenu('Mail');
    fireEvent.click(menuItem('Rearrange links'));
    expect(screen.getByRole('group', { name: 'Rearrange quick links' })).toBeTruthy();
    fireEvent.keyDown(icon('Mail'), { key: 'ArrowRight' });
    fireEvent.keyDown(icon('Mail'), { key: 'ArrowRight' });
    expect(names()).toEqual(['News', 'Docs', 'Mail']);
    expect(icon('Mail').getAttribute('aria-label')).toBe('Mail, position 3 of 3');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('group', { name: 'Rearrange quick links' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Add link' })).toBeTruthy();
  });

  it('a link does not open while rearranging, and Escape leaves', () => {
    render(<DockBar />);
    openMenu('Mail');
    fireEvent.click(menuItem('Rearrange links'));
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    icon('Mail').dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
  });

  it('holding an icon starts edit mode, and the click that ends the hold does not navigate', () => {
    vi.useFakeTimers();
    render(<DockBar />);
    const mail = icon('Mail');
    fireEvent.pointerDown(mail, { button: 0, isPrimary: true, pointerId: 1, clientX: 10, clientY: 10 });
    act(() => vi.advanceTimersByTime(HOLD_MS + 10));
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
    fireEvent.pointerUp(document, { pointerId: 1 });
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    mail.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
  });

  it('a press that moves before the hold is an ordinary click', () => {
    vi.useFakeTimers();
    render(<DockBar />);
    fireEvent.pointerDown(icon('Mail'), { button: 0, isPrimary: true, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(document, { pointerId: 1, clientX: 40, clientY: 10 });
    act(() => vi.advanceTimersByTime(HOLD_MS + 10));
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
  });

  it('drags a link onto another slot and saves once, on drop', () => {
    render(<DockBar />);
    openMenu('Mail');
    fireEvent.click(menuItem('Rearrange links'));
    // jsdom has no layout: give each slot a 28 px box in a row, 44 px apart.
    for (const el of document.querySelectorAll<HTMLElement>('[data-dock-slot]')) {
      const x = Number(el.dataset.dockSlot) * 44;
      el.getBoundingClientRect = () => ({ left: x, right: x + 28, top: 0, bottom: 28 }) as DOMRect;
    }
    fireEvent.pointerDown(icon('Mail'), { button: 0, isPrimary: true, pointerId: 2, clientX: 14, clientY: 14 });
    fireEvent.pointerMove(document, { pointerId: 2, clientX: 60, clientY: 14 });
    fireEvent.pointerMove(document, { pointerId: 2, clientX: 102, clientY: 14 });
    expect(names()).toEqual(['Mail', 'News', 'Docs']);
    fireEvent.pointerUp(document, { pointerId: 2 });
    expect(names()).toEqual(['News', 'Docs', 'Mail']);
  });
});
