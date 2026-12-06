import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { withAppearance, type GridItem } from '../../../lib/dashboard-grid';
import { withLayer } from '../../../lib/grid-engine/layers';
import type { ItemAppearance } from '../../../lib/grid-engine/appearance';
import { AppearanceEditor } from '../AppearanceEditor';

vi.mock('../../../hooks/useLiquidGlass', () => ({ useLiquidGlass: () => ({ current: null }) }));

/** Open a disclosure by its title. */
const openSection = (name: string) => fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}`) }));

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
  it('is a labelled dialog with the controls of the plan, the rare ones folded away', () => {
    render(<Harness />);
    expect(screen.getByRole('dialog', { name: 'Clock and greeting appearance' })).toBeTruthy();
    for (const name of ['Glass', 'Tint', 'Outline', 'Clear', 'Solid'])
      expect(screen.getByRole('radio', { name })).toBeTruthy();
    for (const name of ['Square', 'Soft', 'Round', 'Circle', 'Off', 'S', 'M', 'L'])
      expect(screen.getByRole('radio', { name })).toBeTruthy();
    // Effects, layer and size modes are closed until wanted.
    expect(screen.getByRole('button', { name: /^Effects/ }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('switch', { name: 'Blur' })).toBeNull();
    openSection('Effects');
    for (const name of ['Blur', 'Grain', 'Gloss', 'Glow'])
      expect(screen.getByRole('switch', { name }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('button', { name: /^Reset/ }).getAttribute('aria-disabled')).toBe('true');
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

  it('picks a shadow from off to large', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    expect((screen.getByRole('radio', { name: 'Off' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'L' }));
    expect(onChange).toHaveBeenLastCalledWith({ sh: 3 });
    fireEvent.click(screen.getByRole('radio', { name: 'S' }));
    expect(onChange).toHaveBeenLastCalledWith({ sh: 1 });
    fireEvent.click(screen.getByRole('radio', { name: 'Off' }));
    expect(onChange).toHaveBeenLastCalledWith(undefined);
  });

  it('floats the tile above others and orders it once, the order control showing only once it floats', () => {
    const onLayer = vi.fn();
    render(<Harness onLayer={onLayer} />);
    openSection('Layer');
    const float = screen.getByRole('switch', { name: 'Float above' });
    expect(float.getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Forward' })).toBeNull();
    fireEvent.click(float);
    expect(onLayer).toHaveBeenLastCalledWith({ ov: true });
    expect(float.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Forward' }));
    fireEvent.click(screen.getByRole('button', { name: 'Forward' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onLayer).toHaveBeenLastCalledWith({ z: 1 });
    expect(screen.getByRole('group', { name: 'Layer order' }).textContent).toBe('BackForward');
    expect(screen.getByText('Layer 1.')).toBeTruthy();
    // There is one ordering control, not two.
    expect(screen.queryByRole('group', { name: 'Order' })).toBeNull();
    fireEvent.click(float);
    expect(screen.queryByRole('button', { name: 'Forward' })).toBeNull();
  });

  it('says why an order button does nothing at the end of the stack', () => {
    const onLayer = vi.fn();
    render(<Harness onLayer={onLayer} />);
    openSection('Layer');
    fireEvent.click(screen.getByRole('switch', { name: 'Float above' }));
    const back = screen.getByRole('button', { name: 'Back' });
    expect(back.getAttribute('aria-disabled')).toBe('false');
    for (let n = 0; n < 50; n++) fireEvent.click(back);
    onLayer.mockClear();
    expect(back.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(back);
    expect(onLayer).not.toHaveBeenCalled();
    expect(screen.getByText('Already at the back.')).toBeTruthy();
  });

  it('toggles effects, which combine, in a fixed order, and counts them', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    openSection('Effects');
    fireEvent.click(screen.getByRole('switch', { name: 'Glow' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Blur' }));
    expect(onChange).toHaveBeenLastCalledWith({ e: ['b', 'i'] });
    expect(screen.getByRole('switch', { name: 'Glow' }).getAttribute('aria-checked')).toBe('true');
    expect(within(screen.getByRole('button', { name: /^Effects/ })).getByLabelText('2 on')).toBeTruthy();
    fireEvent.click(screen.getByRole('switch', { name: 'Glow' }));
    expect(onChange).toHaveBeenLastCalledWith({ e: ['b'] });
  });

  it('a disclosure points at its panel and says what is set while closed', () => {
    render(<Harness start={{ e: ['n'] }} />);
    const head = screen.getByRole('button', { name: /^Effects/ });
    expect(head.textContent).toContain('Grain');
    openSection('Effects');
    expect(head.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(head.getAttribute('aria-controls')!)).toBeTruthy();
  });

  it('previews the corner on the tile while the slider is held and puts it back before the one commit', () => {
    const tile = document.createElement('div');
    tile.className = 'grid-edit-tile';
    document.body.append(tile);
    const onChange = vi.fn();
    const button = document.createElement('button');
    tile.append(button);
    render(
      <AppearanceEditor item={base('clock')} anchor={button} onChange={onChange} onLayer={vi.fn()} onClose={vi.fn()} />,
    );
    const slider = screen.getByRole('slider', { name: /Corner radius/ });
    fireEvent.change(slider, { target: { value: '10' } });
    expect(tile.style.getPropertyValue('--ap-rr')).toBe('20');
    expect(screen.getByText('10%')).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyUp(slider, { key: 'ArrowRight' });
    expect(tile.style.getPropertyValue('--ap-rr')).toBe('');
    expect(onChange).toHaveBeenCalledTimes(1);
    tile.remove();
  });

  it('Reset clears everything, and is aria-disabled once there is nothing to clear', () => {
    const onChange = vi.fn();
    render(<Harness start={{ s: 'o', sh: 2, e: ['g'] }} onChange={onChange} />);
    expect(screen.getByRole('img', { name: 'changed' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Reset/ }));
    expect(onChange).toHaveBeenCalledWith(undefined);
    expect(screen.getByRole('button', { name: /^Reset/ }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.queryByRole('img', { name: 'changed' })).toBeNull();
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
    vi.useFakeTimers();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    // It leaves over 180ms, then asks to be closed.
    expect(screen.getByRole('dialog').hasAttribute('data-leaving')).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(200));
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
    vi.useFakeTimers();
    fireEvent.pointerDown(document.body);
    act(() => void vi.advanceTimersByTime(200));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
