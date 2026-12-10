import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  WIDGETS,
  defaultLayout,
  gridShape,
  layoutFor,
  type GridItem,
  type WidgetId,
} from '../../../lib/dashboard-grid';
import type { HiddenReason } from '../../../lib/widget-visibility';

// The widgets themselves are not under test here.
vi.mock('../widget-content', () => ({
  WIDGET_CONTENT: new Proxy({}, { get: () => () => null }),
}));
vi.mock('../../../hooks/useLiquidGlass', () => ({
  remeasureGlass: vi.fn(),
  useLiquidGlass: () => ({ current: null }),
  attachGlass: vi.fn(() => vi.fn()),
}));

const { LayoutEditor } = await import('../LayoutEditor');

const shape = gridShape(1280, 800);
const layout = layoutFor(defaultLayout, shape);

/** How a screen reader is told where a widget is: 1-based column and row, then its size. */
const where = (label: string, p: { x: number; y: number; w: number; h: number }, dx = 0, dy = 0) =>
  `${label}: column ${p.x + dx + 1}, row ${p.y + dy + 1}, ${p.w} by ${p.h}`;
const quotePlace = defaultLayout.items.find((g) => g.i === 'quote')! as Omit<GridItem, 'i'>;
const tile0 = (label: string) => screen.getByLabelText(new RegExp(`^${label}:`));

function setup({
  hidden = new Map(),
  show = vi.fn(() => true),
  remembered = vi.fn(() => undefined),
  onResetShared,
}: {
  onResetShared?: () => () => void;
  hidden?: Map<WidgetId, HiddenReason>;
  show?: (id: WidgetId, reason: HiddenReason) => boolean;
  remembered?: (id: WidgetId) => GridItem | undefined;
} = {}) {
  const onSave = vi.fn();
  const onDone = vi.fn();
  const hide = vi.fn();
  const drawn = layout.filter((g) => !hidden.has(g.i));
  render(
    <LayoutEditor
      shape={shape}
      layout={drawn}
      width={1280}
      height={800}
      onSave={onSave}
      onDone={onDone}
      onResetShared={onResetShared}
      hidden={hidden}
      hide={hide}
      show={show}
      remembered={remembered}
    />,
  );
  return { onSave, onDone, hide };
}

/** The editor's spoken status (the dialog's stepper is a status too). */
const said = () => document.querySelector('p[role="status"]')?.textContent;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('LayoutEditor', () => {
  it('moves a widget with the arrow keys, says where it went, and saves after a pause', () => {
    const { onSave } = setup();
    fireEvent.keyDown(screen.getByLabelText(/^Quote:/), { key: 'ArrowRight' });
    expect(screen.getByRole('status').textContent).toBe(where('Quote', quotePlace, 1));
    expect(onSave).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1000));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0]).toContainEqual({ i: 'quote', ...quotePlace, x: quotePlace.x + 1 });
  });

  it('refuses a move onto two widgets and says so', () => {
    setup();
    // Weather grows a cell a press; the links widget's left edge is reached after the free cells, and one more press is refused.
    const weather = screen.getByLabelText(/^Weather:/);
    const free = WIDGETS.links.big.x - (WIDGETS.weather.big.x + WIDGETS.weather.big.w);
    for (let n = 0; n <= free; n++) fireEvent.keyDown(weather, { key: 'ArrowRight', shiftKey: true });
    expect(screen.getByRole('status').textContent).toBe('Weather cannot go further');
  });

  it('undoes, resets, and saves straight away on Done or Escape', () => {
    const { onSave, onDone } = setup();
    fireEvent.keyDown(screen.getByLabelText(/^Quote:/), { key: 'ArrowRight' });
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByLabelText(/^Quote:/).getAttribute('aria-label')).toContain(
      `column ${quotePlace.x + 1}, row ${quotePlace.y + 1}`,
    );
    // Nothing differs from the defaults now, so there is nothing to reset - and it says so.
    expect(screen.getByRole('button', { name: 'Reset' }).getAttribute('aria-disabled')).toBe('true');
    fireEvent.keyDown(screen.getByLabelText(/^Quote:/), { key: 'ArrowRight' });
    expect(screen.getByRole('button', { name: 'Reset' }).getAttribute('aria-disabled')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset layout' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onDone).toHaveBeenCalled();
    expect(onSave).toHaveBeenLastCalledWith(layout, expect.any(Set));
  });

  it('adds a sidebar section from the tray, focuses it, and removes it with Delete', () => {
    const { onSave } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Add a widget' }));
    fireEvent.click(screen.getByRole('button', { name: /^Tasks/ }));
    act(() => vi.advanceTimersByTime(0));
    const tile = screen.getByLabelText(/^Tasks:/);
    expect(document.activeElement).toBe(tile);
    expect(screen.getByRole('status').textContent).toBe(`${where('Tasks', WIDGETS.todo.big)}. Added`);
    act(() => vi.advanceTimersByTime(1000));
    expect(onSave.mock.lastCall?.[0]).toContainEqual(expect.objectContaining({ i: 'todo' }));

    fireEvent.keyDown(tile, { key: 'Delete' });
    expect(screen.queryByLabelText(/^Tasks:/)).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Tasks removed, back in the sidebar');
  });

  it('takes a core widget off the grid by switching it off; the clock stays', () => {
    const { hide } = setup();
    fireEvent.keyDown(screen.getByLabelText(/^Quote:/), { key: 'Delete' });
    expect(screen.queryByLabelText(/^Quote:/)).toBeNull();
    expect(hide).toHaveBeenCalledWith('quote');
    expect(screen.getByRole('status').textContent).toBe('Quote removed. Add a widget brings it back');

    fireEvent.keyDown(screen.getByLabelText(/^Clock and greeting:/), { key: 'Delete' });
    expect(screen.getByLabelText(/^Clock and greeting:/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove Clock and greeting' })).toBeNull();
  });

  it('lists hidden widgets with their reason, and puts one back where it was', () => {
    const show = vi.fn(() => true);
    const remembered = vi.fn(() => ({ i: 'quote' as const, ...quotePlace }));
    setup({ hidden: new Map([['quote', 'off']]), show, remembered });
    expect(screen.queryByLabelText(/^Quote:/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add a widget' }));
    const item = screen.getByRole('button', { name: /^Quote\s*Turned off$/ });
    fireEvent.click(item);
    expect(show).toHaveBeenCalledWith('quote', 'off');
    expect(screen.getByLabelText(new RegExp(`^${where('Quote', quotePlace)}`))).toBeTruthy();
  });

  it('leaves edit mode when a hidden widget needs setting up first', () => {
    const show = vi.fn(() => false);
    const { onDone } = setup({ hidden: new Map([['finance', 'setup']]), show });
    fireEvent.click(screen.getByRole('button', { name: 'Add a widget' }));
    fireEvent.click(screen.getByRole('button', { name: /^Finance\s*Set it up first$/ }));
    expect(show).toHaveBeenCalledWith('finance', 'setup');
    expect(onDone).toHaveBeenCalled();
    expect(screen.queryByLabelText(/^Finance:/)).toBeNull();
  });

  it("sets where a widget's content sits", () => {
    const { onSave } = setup();
    const tile = screen.getByLabelText(/^Weather:/);
    expect(tile.dataset.align).toBe('start');
    fireEvent.click(screen.getAllByRole('button', { name: 'Weather content position' })[0]);
    fireEvent.click(screen.getByRole('radio', { name: 'Content centred' }));
    expect(screen.getByLabelText(/^Weather:/).dataset.align).toBe('center');
    act(() => vi.advanceTimersByTime(1000));
    expect(onSave.mock.lastCall?.[0]).toContainEqual(expect.objectContaining({ i: 'weather', a: 'center' }));
  });

  it('sets the vertical spot and the direction, and stores only what differs from the default', () => {
    const { onSave } = setup();
    fireEvent.click(screen.getAllByRole('button', { name: 'Weather content position' })[0]);
    fireEvent.click(screen.getByRole('radio', { name: 'Content bottom, end' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Weather content in a row' })[0]);
    const tile = screen.getByLabelText(/^Weather:/);
    expect(tile.dataset.valign).toBe('end');
    expect(tile.dataset.dir).toBe('row');
    act(() => vi.advanceTimersByTime(1000));
    expect(onSave.mock.lastCall?.[0]).toContainEqual(
      expect.objectContaining({ i: 'weather', a: 'end', va: 'end', d: 'row' }),
    );
  });

  it('centres a widget with C, into free cells only', () => {
    setup();
    const quote = () => screen.getByLabelText(/^Quote:/);
    fireEvent.keyDown(quote(), { key: 'ArrowRight' });
    fireEvent.keyDown(quote(), { key: 'c' });
    expect(screen.getByRole('status').textContent).toBe(`${where('Quote', quotePlace)}. Centred`);
    expect(quote().dataset.align).toBe('center');

    // Weather would have to push the quick links aside.
    fireEvent.keyDown(screen.getByLabelText(/^Weather:/), { key: 'c' });
    expect(screen.getByRole('status').textContent).toBe('Weather cannot be centred there');
  });
  it('styles a tile from its appearance button, undoes it, and Escape closes only the dialog', () => {
    const { onSave, onDone } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Quote appearance' }));
    const dialog = screen.getByRole('dialog', { name: /Quote.*appearance/ });
    fireEvent.click(screen.getByRole('radio', { name: 'Outline' }));
    fireEvent.click(screen.getByRole('radio', { name: 'S' }));
    const tile = screen.getByLabelText(/^Quote:/);
    expect(tile.dataset.surface).toBe('o');
    act(() => vi.advanceTimersByTime(1000));
    expect(onSave.mock.lastCall?.[0]).toContainEqual(expect.objectContaining({ i: 'quote', ap: { s: 'o', sh: 1 } }));
    fireEvent.keyDown(dialog, { key: 'Escape' });
    act(() => vi.advanceTimersByTime(300));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(tile.dataset.surface).toBeUndefined();
  });

  it('A opens the appearance dialog for the focused tile', () => {
    setup();
    fireEvent.keyDown(screen.getByLabelText(/^Weather:/), { key: 'a' });
    expect(screen.getByRole('dialog', { name: /Weather.*appearance/ })).toBeTruthy();
  });

  it('floats a tile above the others from the appearance dialog, keeps it over a tile, and undoes it', () => {
    const { onSave } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Weather appearance' }));
    fireEvent.click(screen.getByRole('button', { name: /^Layer/ }));
    fireEvent.click(screen.getByRole('switch', { name: 'Float above' }));
    fireEvent.click(screen.getByRole('button', { name: 'Forward' }));
    expect(said()).toBe('Weather: layer 1');
    act(() => vi.advanceTimersByTime(1000));
    expect(onSave.mock.lastCall?.[0]).toContainEqual(expect.objectContaining({ i: 'weather', ov: true, z: 1 }));
    // It floats, so a nudge into the links tile is accepted rather than refused.
    const weather = screen.getByLabelText(/^Weather:/);
    const free = WIDGETS.links.big.x - (WIDGETS.weather.big.x + WIDGETS.weather.big.w);
    for (let n = 0; n <= free; n++) fireEvent.keyDown(weather, { key: 'ArrowRight' });
    expect(said()).not.toMatch(/cannot/);
    expect(weather.style.getPropertyValue('--z')).not.toBe('');
    const undo = screen.getByRole('button', { name: 'Undo' });
    while (undo.getAttribute('aria-disabled') !== 'true') fireEvent.click(undo);
    expect(weather.style.getPropertyValue('--z')).toBe('');
  });

  it('a floating tile over another is lifted in the editor as on the page', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Weather appearance' }));
    fireEvent.click(screen.getByRole('button', { name: /^Layer/ }));
    fireEvent.click(screen.getByRole('switch', { name: 'Float above' }));
    const weather = screen.getByLabelText(/^Weather:/);
    expect(weather.dataset.lift).toBeUndefined();
    const free = WIDGETS.links.big.x - (WIDGETS.weather.big.x + WIDGETS.weather.big.w);
    for (let n = 0; n <= free; n++) fireEvent.keyDown(weather, { key: 'ArrowRight' });
    expect(weather.dataset.lift).toBe('2');
  });

  describe('reset confirm', () => {
    it('asks first: Cancel and Escape leave the layout, Escape does not leave edit mode', () => {
      const { onDone } = setup();
      fireEvent.keyDown(tile0('Quote'), { key: 'ArrowRight' });
      fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
      expect(screen.getByRole('alertdialog', { name: 'Reset layout' })).toBeTruthy();
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(onDone).not.toHaveBeenCalled();
      expect(said()).not.toMatch(/default places/);
      fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
      fireEvent.click(screen.getByRole('button', { name: 'Reset layout' }));
      expect(said()).toBe('Widgets back in their default places');
    });
  });

  describe('selection, lock and groups (#648)', () => {
    const tile = (label: string) => screen.getByLabelText(new RegExp(`^${label}:`));

    it('click selects, Shift-click adds, Escape clears before it leaves', () => {
      const { onDone } = setup();
      fireEvent.click(tile('Quote'));
      expect(tile('Quote').dataset.selected).toBe('true');
      fireEvent.click(tile('Main focus'), { shiftKey: true });
      expect(tile('Quote').dataset.selected).toBe('true');
      expect(tile('Main focus').dataset.selected).toBe('true');
      fireEvent.click(tile('Weather'));
      expect(tile('Quote').dataset.selected).toBeUndefined();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(tile('Weather').dataset.selected).toBeUndefined();
      expect(onDone).not.toHaveBeenCalled();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(onDone).toHaveBeenCalled();
    });

    it('a click on empty ground clears the selection', () => {
      setup();
      fireEvent.click(tile('Quote'));
      fireEvent.click(document.body);
      expect(tile('Quote').dataset.selected).toBeUndefined();
    });

    it('groups two selected tiles, selects them together, and moves them with one key press and one undo', () => {
      const { onSave } = setup();
      expect(screen.queryByRole('button', { name: /^Group/ })).toBeNull();
      expect(screen.queryByRole('button', { name: /^Ungroup/ })).toBeNull();
      fireEvent.click(tile('Quote'));
      expect(screen.queryByRole('button', { name: /^Group/ })).toBeNull();
      fireEvent.click(tile('Main focus'), { shiftKey: true });
      fireEvent.click(screen.getByRole('button', { name: /^Group/ }));
      expect(screen.getByText('Group (2)')).toBeTruthy();
      expect(said()).toBe('2 widgets grouped');
      fireEvent.click(tile('Weather'));
      fireEvent.click(tile('Quote'));
      expect(tile('Main focus').dataset.selected).toBe('true');

      fireEvent.keyDown(tile('Quote'), { key: 'ArrowRight' });
      const quote = layout.find((g) => g.i === 'quote')!;
      const focus = layout.find((g) => g.i === 'focus')!;
      expect(tile('Quote').getAttribute('aria-label')).toContain(`column ${quote.x + 2}`);
      expect(tile('Main focus').getAttribute('aria-label')).toContain(`column ${focus.x + 2}`);
      act(() => vi.advanceTimersByTime(1000));
      expect(onSave.mock.lastCall?.[0]).toContainEqual(
        expect.objectContaining({ i: 'quote', g: 'g1', x: quote.x + 1 }),
      );

      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
      expect(tile('Quote').getAttribute('aria-label')).toContain(`column ${quote.x + 1}`);
      expect(tile('Main focus').getAttribute('aria-label')).toContain(`column ${focus.x + 1}`);

      fireEvent.click(screen.getByRole('button', { name: /^Ungroup/ }));
      expect(tile('Quote').dataset.group).toBeUndefined();
    });

    it('a locked tile refuses to move, centre and be removed, shows a badge, and unlocks', () => {
      const { onSave, hide } = setup();
      fireEvent.click(tile('Quote'));
      fireEvent.click(screen.getByRole('button', { name: /^Lock/ }));
      expect(said()).toBe('Quote locked');
      expect(tile('Quote').dataset.locked).toBe('true');
      expect(tile('Quote').querySelector('.grid-edit-lock-badge')).not.toBeNull();
      const before = tile('Quote').getAttribute('aria-label')!.split('.')[0];

      for (const key of ['ArrowRight', 'c', 'Delete']) {
        fireEvent.keyDown(tile('Quote'), { key });
        expect(said()).toBe('Quote is locked: unlock it first');
      }
      fireEvent.keyDown(tile('Quote'), { key: 'ArrowRight', shiftKey: true });
      expect(said()).toBe('Quote is locked: unlock it first');
      expect(screen.queryByRole('button', { name: 'Remove Quote' })).toBeNull();
      // The refusal is also shown: the tile shakes and a toast offers Unlock.
      expect(tile('Quote').dataset.shake).toBe('true');
      expect(screen.getByRole('group', { name: 'Locked' }).textContent).toBe('Quote is lockedUnlock');
      expect(hide).not.toHaveBeenCalled();
      expect(tile('Quote').getAttribute('aria-label')!.split('.')[0]).toBe(before);

      act(() => vi.advanceTimersByTime(1000));
      expect(onSave.mock.lastCall?.[0]).toContainEqual(expect.objectContaining({ i: 'quote', lk: true }));

      fireEvent.click(within(screen.getByRole('toolbar')).getByRole('button', { name: /^Unlock/ }));
      expect(tile('Quote').dataset.locked).toBeUndefined();
      fireEvent.keyDown(tile('Quote'), { key: 'ArrowRight' });
      expect(said()).not.toMatch(/locked/);
    });

    it('L locks the focused tile, and a lock on a group locks every member', () => {
      setup();
      fireEvent.click(tile('Quote'));
      fireEvent.click(tile('Main focus'), { shiftKey: true });
      fireEvent.click(screen.getByRole('button', { name: /^Group/ }));
      fireEvent.keyDown(tile('Quote'), { key: 'l' });
      expect(said()).toBe('2 widgets locked');
      expect(tile('Main focus').dataset.locked).toBe('true');
    });
  });

  describe('undo takes back what a step switched, not only the tiles', () => {
    const undo = () => fireEvent.click(screen.getByRole('button', { name: 'Undo' }));

    it('undoing the removal of a core widget turns it back on', () => {
      const show = vi.fn(() => true);
      const { hide } = setup({ show });
      fireEvent.keyDown(screen.getByLabelText(/^Quote:/), { key: 'Delete' });
      expect(hide).toHaveBeenCalledWith('quote');
      undo();
      expect(screen.getByLabelText(/^Quote:/)).toBeTruthy();
      expect(show).toHaveBeenCalledWith('quote', 'off');
    });

    it('undoing an add turns a switched-off widget back off', () => {
      const show = vi.fn(() => true);
      const remembered = vi.fn(() => ({ i: 'quote' as const, ...quotePlace }));
      const { hide } = setup({ hidden: new Map([['quote', 'off']]), show, remembered });
      fireEvent.click(screen.getByRole('button', { name: 'Add a widget' }));
      fireEvent.click(screen.getByRole('button', { name: /^Quote\s*Turned off$/ }));
      undo();
      expect(screen.queryByLabelText(/^Quote:/)).toBeNull();
      expect(hide).toHaveBeenCalledWith('quote');
    });

    it('undoing a reset puts back the widgets it brought back', () => {
      const restore = vi.fn();
      const onResetShared = vi.fn(() => restore);
      setup({ onResetShared });
      fireEvent.keyDown(screen.getByLabelText(/^Quote:/), { key: 'ArrowRight' });
      fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
      fireEvent.click(screen.getByRole('button', { name: 'Reset layout' }));
      expect(onResetShared).toHaveBeenCalledTimes(1);
      expect(restore).not.toHaveBeenCalled();
      undo();
      expect(restore).toHaveBeenCalledTimes(1);
    });
  });

  describe('the window changes shape while editing', () => {
    const narrow = gridShape(900, 800);
    const narrowLayout = layoutFor(defaultLayout, narrow);

    it('saves the wide edits as wide, then edits the narrow layout from scratch (no wide draft in narrow cells)', () => {
      const onSave = vi.fn();
      const props = {
        onDone: vi.fn(),
        hidden: new Map<WidgetId, HiddenReason>(),
        hide: vi.fn(),
        show: vi.fn(() => true),
        remembered: () => undefined,
        onSave,
      };
      const { rerender } = render(<LayoutEditor shape={shape} layout={layout} width={1280} height={800} {...props} />);
      fireEvent.keyDown(screen.getByLabelText(/^Quote:/), { key: 'ArrowRight' });
      rerender(<LayoutEditor shape={narrow} layout={narrowLayout} width={900} height={800} {...props} />);
      // The pending wide edit is stored on the way out, not lost and not written into the narrow list.
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(onSave.mock.calls[0]![0]).toContainEqual({ i: 'quote', ...quotePlace, x: quotePlace.x + 1 });
      // What is drawn and what a later save carries is the narrow layout, inside the narrow grid.
      act(() => vi.advanceTimersByTime(1000));
      for (const g of narrowLayout) expect(screen.getByLabelText(new RegExp(`^${WIDGETS[g.i].label}:`))).toBeTruthy();
      expect(onSave).toHaveBeenCalledTimes(1);
      fireEvent.keyDown(screen.getByLabelText(/^Quote:/), { key: 'ArrowLeft' });
      act(() => vi.advanceTimersByTime(1000));
      const saved = onSave.mock.lastCall![0] as GridItem[];
      for (const g of saved) expect(g.x + g.w, `${g.i} inside ${narrow.cols} columns`).toBeLessThanOrEqual(narrow.cols);
    });
  });
});

describe('LayoutEditor with a pointer and with Enter', () => {
  // The cells of this 1280 x 800 window, as the editor measures them.
  const cellX = (1280 - 32 - (shape.cols - 1) * 4) / shape.cols + 4;
  const cellY = (800 - 32 - (shape.rows - 1) * 4) / shape.rows + 4;

  const drag = (from: Element, tile: Element, dx: number, dy: number) => {
    const at = { pointerId: 1, button: 0 };
    fireEvent.pointerDown(from, { ...at, clientX: 500, clientY: 500 });
    fireEvent.pointerMove(tile, { ...at, clientX: 500 + dx * cellX, clientY: 500 + dy * cellY });
    fireEvent.pointerUp(tile, at);
  };
  const handle = (tile: Element, edge: string) => tile.querySelector(`[data-edge="${edge}"]`)!;
  const saved = (onSave: ReturnType<typeof vi.fn>, id: WidgetId) => {
    act(() => vi.advanceTimersByTime(1000));
    return (onSave.mock.lastCall?.[0] as GridItem[]).find((g) => g.i === id);
  };

  it('moves a tile by dragging it, and one Undo puts it back', () => {
    const { onSave } = setup();
    const quote = tile0('Quote');
    drag(quote, quote, 4, 0);
    expect(saved(onSave, 'quote')).toMatchObject({ x: quotePlace.x + 4, y: quotePlace.y });
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(saved(onSave, 'quote')).toMatchObject({ x: quotePlace.x });
  });

  it.each([
    ['w', -2, 0, { x: quotePlace.x - 2, w: quotePlace.w + 2 }],
    ['e', 2, 0, { x: quotePlace.x, w: quotePlace.w + 2 }],
    ['n', 0, 1, { y: quotePlace.y + 1, h: quotePlace.h - 1 }],
    ['nw', 2, 1, { x: quotePlace.x + 2, w: quotePlace.w - 2, y: quotePlace.y + 1, h: quotePlace.h - 1 }],
  ])('resizes from the %s side', (edge, dx, dy, expected) => {
    const { onSave } = setup();
    const quote = tile0('Quote');
    drag(handle(quote, edge), quote, dx, dy);
    expect(saved(onSave, 'quote')).toMatchObject(expected);
  });

  it('tells the page where the tile is while it is still being dragged', () => {
    const onDraft = vi.fn();
    render(
      <LayoutEditor
        shape={shape}
        layout={layout}
        width={1280}
        height={800}
        onSave={vi.fn()}
        onDone={vi.fn()}
        onDraft={onDraft}
        hidden={new Map()}
        hide={vi.fn()}
        show={vi.fn(() => true)}
        remembered={vi.fn(() => undefined)}
      />,
    );
    const quote = tile0('Quote');
    fireEvent.pointerDown(quote, { pointerId: 1, button: 0, clientX: 500, clientY: 500 });
    fireEvent.pointerMove(quote, { pointerId: 1, clientX: 500 + 4 * cellX, clientY: 500 });
    const shown = onDraft.mock.lastCall?.[0] as GridItem[];
    expect(shown.find((g) => g.i === 'quote')).toMatchObject({ x: quotePlace.x + 4 });
  });

  it('is done with Enter, from a tile as well', () => {
    const { onDone, onSave } = setup();
    fireEvent.keyDown(tile0('Quote'), { key: 'ArrowRight' });
    fireEvent.keyDown(tile0('Quote'), { key: 'Enter' });
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('leaves Enter to the button that has focus', () => {
    const { onDone } = setup();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Undo' }), { key: 'Enter' });
    expect(onDone).not.toHaveBeenCalled();
  });
});
