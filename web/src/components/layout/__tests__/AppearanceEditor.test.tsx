import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { withAppearance, type GridItem } from '../../../lib/dashboard-grid';
import { withLayer } from '../../../lib/grid-engine/layers';
import type { ItemAppearance } from '../../../lib/grid-engine/appearance';
import { AppearanceEditor } from '../AppearanceEditor';

const base = (id: GridItem['i'], ap?: ItemAppearance): GridItem => ({
  i: id,
  x: 0,
  y: 0,
  w: 10,
  h: 6,
  ...(ap ? { ap } : {}),
});

/** The editor as LayoutEditor drives it: each change goes back in as the item. */
function Harness({
  id = 'clock',
  start,
  onChange,
  onLayer,
  onClose,
}: {
  id?: GridItem['i'];
  start?: ItemAppearance;
  onChange?: (ap: ItemAppearance | undefined) => void;
  onLayer?: (patch: { ov?: boolean; z?: number }) => void;
  onClose?: () => void;
}) {
  const [item, setItem] = useState(base(id, start));
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <button ref={setAnchor}>open</button>
      {anchor && (
        <AppearanceEditor
          item={item}
          anchor={anchor}
          onChange={(ap) => {
            onChange?.(ap);
            setItem(withAppearance([item], id, ap)[0]);
          }}
          onLayer={(patch) => {
            onLayer?.(patch);
            setItem(withLayer([item], id, patch)[0]);
          }}
          onClose={onClose ?? (() => {})}
        />
      )}
    </>
  );
}

afterEach(() => vi.useRealTimers());

describe('AppearanceEditor', () => {
  it('is a labelled dialog with the controls of the plan', () => {
    render(<Harness />);
    expect(screen.getByRole('dialog', { name: 'Clock and greeting appearance' })).toBeTruthy();
    for (const name of ['Glass', 'Tint', 'Outline', 'Clear', 'Solid'])
      expect(screen.getByRole('radio', { name })).toBeTruthy();
    for (const name of ['Blur', 'Grain', 'Gloss', 'Glow'])
      expect(screen.getByRole('button', { name }).getAttribute('aria-pressed')).toBe('false');
    expect((screen.getByRole('button', { name: 'Reset to default' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("starts on the widget's own surface and moves focus into the dialog", () => {
    render(<Harness id="todo" />);
    expect((screen.getByRole('radio', { name: 'Glass' }) as HTMLInputElement).checked).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Glass' }));
  });

  it('choosing a surface reports it; choosing the default again reports nothing', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Outline' }));
    expect(onChange).toHaveBeenLastCalledWith({ s: 'o' });
    fireEvent.click(screen.getByRole('radio', { name: 'Clear' }));
    expect(onChange).toHaveBeenLastCalledWith(undefined);
  });

  it('shows a colour only for tint, outline and solid', () => {
    render(<Harness />);
    expect(screen.queryByRole('textbox', { name: 'Colour hex' })).toBeNull();
    for (const [name, shown] of [
      ['Glass', false],
      ['Tint', true],
      ['Outline', true],
      ['Clear', false],
      ['Solid', true],
    ] as const) {
      fireEvent.click(screen.getByRole('radio', { name }));
      expect(!!screen.queryByRole('textbox', { name: 'Colour hex' })).toBe(shown);
    }
  });

  it('a typed colour settles into one change; an invalid one is flagged and reverts on blur', () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    render(<Harness start={{ s: 's' }} onChange={onChange} />);
    const hex = screen.getByRole('textbox', { name: 'Colour hex' });
    expect((hex as HTMLInputElement).value).toBe('#ffffff');
    fireEvent.change(hex, { target: { value: '#12' } });
    expect(hex.getAttribute('aria-invalid')).toBe('true');
    fireEvent.change(hex, { target: { value: '#F4E9CD' } });
    fireEvent.change(hex, { target: { value: '#f4e9ce' } });
    act(() => void vi.advanceTimersByTime(300));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ s: 's', c: '#f4e9ce' });
    fireEvent.change(hex, { target: { value: 'nope' } });
    fireEvent.blur(hex);
    expect((hex as HTMLInputElement).value).toBe('#f4e9ce');
  });

  it('sets one continuous corner radius from the presets or the slider', () => {
    const onChange = vi.fn();
    render(<Harness start={{ r: 2 }} onChange={onChange} />);
    expect((screen.getByRole('radio', { name: 'Round' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Circle' }));
    expect(onChange).toHaveBeenLastCalledWith({ rr: 100 });
    const slider = screen.getByRole('slider', { name: /Corner radius/ });
    fireEvent.change(slider, { target: { value: '20' } });
    fireEvent.keyUp(slider, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith({ rr: 40 });
    expect((screen.getByRole('radio', { name: 'Circle' }) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole('radio', { name: 'Square' }));
    expect(onChange).toHaveBeenLastCalledWith({ rr: 0 });
  });

  it('steps the shadow between 0 and 3', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const more = screen.getByRole('button', { name: 'More shadow' });
    const less = screen.getByRole('button', { name: 'Less shadow' });
    expect((less as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(more);
    fireEvent.click(more);
    fireEvent.click(more);
    expect(onChange).toHaveBeenLastCalledWith({ sh: 3 });
    expect((more as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(less);
    expect(onChange).toHaveBeenLastCalledWith({ sh: 2 });
  });

  it('floats the tile above others and orders it, the stepper showing only once it floats', () => {
    const onLayer = vi.fn();
    render(<Harness onLayer={onLayer} />);
    expect(screen.queryByRole('button', { name: 'Forward' })).toBeNull();
    const float = screen.getByRole('button', { name: 'Float above other widgets' });
    expect(float.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(float);
    expect(onLayer).toHaveBeenLastCalledWith({ ov: true });
    expect(float.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Forward' }));
    fireEvent.click(screen.getByRole('button', { name: 'Forward' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onLayer).toHaveBeenLastCalledWith({ z: 1 });
    expect(screen.getByRole('group', { name: 'Order' }).textContent).toContain('1');
    fireEvent.click(float);
    expect(screen.queryByRole('button', { name: 'Forward' })).toBeNull();
  });

  it('toggles effects, which combine, in a fixed order', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Glow' }));
    fireEvent.click(screen.getByRole('button', { name: 'Blur' }));
    expect(onChange).toHaveBeenLastCalledWith({ e: ['b', 'i'] });
    expect(screen.getByRole('button', { name: 'Glow' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Glow' }));
    expect(onChange).toHaveBeenLastCalledWith({ e: ['b'] });
  });

  it('Reset to default clears everything', () => {
    const onChange = vi.fn();
    render(<Harness start={{ s: 'o', sh: 2, e: ['g'] }} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reset to default' }));
    expect(onChange).toHaveBeenCalledWith(undefined);
    expect((screen.getByRole('button', { name: 'Reset to default' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('radio', { name: 'Clear' }) as HTMLInputElement).checked).toBe(true);
  });

  it('keys typed in it never reach the tile (its arrows move, C centres, Delete removes)', () => {
    const above = vi.fn();
    const onChange = vi.fn();
    render(
      <div onKeyDown={above}>
        <Harness start={{ s: 't' }} onChange={onChange} />
      </div>,
    );
    for (const key of ['ArrowRight', 'ArrowDown', 'c', 'a', 'Delete'])
      fireEvent.keyDown(screen.getByRole('radio', { name: 'Clear' }), { key });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Colour hex' }), { key: 'Backspace' });
    expect(above).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('Escape closes it, once, without reaching the document, and focus goes back', () => {
    const onClose = vi.fn();
    const document$ = vi.fn();
    document.addEventListener('keydown', document$);
    const { unmount } = render(<Harness onClose={onClose} />);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document$).not.toHaveBeenCalled();
    document.removeEventListener('keydown', document$);
    unmount();
  });

  it('gives focus back to what had it when the dialog goes away', () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const { unmount } = render(<Harness />);
    expect(document.activeElement).not.toBe(opener);
    unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('a press outside closes it; one inside or on its button does not', () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Tint' }));
    fireEvent.click(screen.getByRole('button', { name: 'open' }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.pointerDown(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
