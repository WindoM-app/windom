import { useState, useEffect, useRef, useCallback } from 'react';
import { Plus } from 'lucide-react';
import { useLinks } from '../../hooks/useLinks';
import { useDockReorder } from '../../hooks/useDockReorder';
import { useSettings } from '../../contexts/SettingsContext';
import { DockIcon, DockItem } from './DockItem';
import { LinkMenu, type MenuAction } from './LinkMenu';
import { DockLinkForm, type DockFormMode } from './DockLinkForm';
import { useDockPaging } from '../../hooks/useDockPaging';
import { useLiquidGlass } from '../../hooks/useLiquidGlass';
import { DOCK_ITEMS_PER_ROW, MAX_LINKS, describePosition } from '../../lib/quick-links';
import type { QuickLink } from '../../types/settings';
import '../ui/feedback.css';

const UNDO_MS = 8000;

type Saved = Awaited<ReturnType<ReturnType<typeof useLinks>['removeLink']>> | undefined;

/** Runs `then` with the save result, at once when the write has already settled. */
function afterSave(result: Saved | Promise<Saved>, then: (r: Saved) => void) {
  if (result && typeof (result as Promise<Saved>).then === 'function') void (result as Promise<Saved>).then(then);
  else then(result as Saved);
}

type ShowPopover = (options?: { source?: HTMLElement }) => void;

/**
 * The quick-links dock. Each icon has a ⋯ menu (edit, move, rearrange,
 * delete). Holding an icon starts edit mode: the dock opens to show every
 * row, icons can be dragged (or moved with the arrow keys) and stop opening
 * their links, until Done, Escape or a click outside.
 */
export function DockBar() {
  const glassRef = useLiquidGlass<HTMLDivElement>('dock');
  const { settings } = useSettings();
  const { links, addLink, removeLink, updateLink, moveLink, insertLink } = useLinks();
  /** The add/edit form: 'add', the index of the link being edited, or closed. */
  const [form, setForm] = useState<DockFormMode>(null);
  const [editing, setEditing] = useState(false);
  const [menu, setMenu] = useState<{ index: number; keyboard: boolean } | null>(null);
  const [removed, setRemoved] = useState<{ link: QuickLink; index: number } | null>(null);
  const [message, setMessage] = useState('');
  const [focusSlot, setFocusSlot] = useState<number | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuTrigger = useRef<HTMLButtonElement | null>(null);
  /** The link whose menu light-dismiss closed a moment ago (its trigger's click must not reopen it). */
  const menuJustClosed = useRef(-1);
  const undoRef = useRef<HTMLButtonElement>(null);
  const editingRef = useRef(editing);
  useEffect(() => {
    editingRef.current = editing;
  }, [editing]);

  const slotAt = useCallback((x: number, y: number) => {
    for (const el of rowsRef.current?.querySelectorAll<HTMLElement>('[data-dock-slot]') ?? []) {
      const r = el.getBoundingClientRect();
      if (x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 6 && y <= r.bottom + 6)
        return Number(el.dataset.dockSlot);
    }
    return null;
  }, []);

  const move = (from: number, to: number, focus: boolean) => {
    const target = Math.max(0, Math.min(links.length - 1, to));
    if (target === from) return;
    moveLink(from, target);
    setMessage(describePosition(links[from]!.name, target, links.length));
    if (focus) setFocusSlot(target);
  };

  const { order, ghost, pressIcon, swallowClick } = useDockReorder({
    count: links.length,
    editing,
    onEnterEdit: () => {
      setEditing(true);
      setMessage('Rearranging links. Drag an icon or use the arrow keys; Escape or Done to finish.');
    },
    onDrop: (from, to) => move(from, to, false),
    slotAt,
  });

  const leaveEditing = useCallback(() => {
    setEditing(false);
    setMessage('Done rearranging');
  }, []);

  // Display order: the live drag order while dragging, the saved order otherwise.
  const shown = order
    ? order.map((index) => ({ link: links[index]!, index }))
    : links.map((link, index) => ({ link, index }));
  // Keys follow the link, not its slot, so a drag or a move never remounts an icon.
  // The id is stable while the URL is edited, so the icon does not remount.
  const keys = links.map((l, i) => l.id ?? `i${i}`);
  const siteIcons = settings.widgets.siteIcons === true;
  const rows: (typeof shown)[] = [];
  for (let i = 0; i < shown.length; i += DOCK_ITEMS_PER_ROW) rows.push(shown.slice(i, i + DOCK_ITEMS_PER_ROW));

  const { activeRow, scrollToRow } = useDockPaging(rowsRef, rows.length, editingRef);

  // Edit mode: every row in view; leave on a press outside the dock or Escape.
  useEffect(() => {
    if (!editing) return;
    rowsRef.current?.scrollTo?.({ top: 0 });
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (wrapperRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      leaveEditing();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || menuRef.current?.matches?.(':popover-open')) return;
      if (document.activeElement?.closest('.dock-form-panel')) return;
      event.stopPropagation();
      leaveEditing();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [editing, leaveEditing]);

  // When edit mode ends, put the dock back on the row it showed.
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editing) scrollToRow(activeRow);
    wasEditing.current = editing;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  // Keep focus on a link after it moves (keyboard and menu moves re-render the row).
  useEffect(() => {
    if (focusSlot === null) return;
    rowsRef.current?.querySelector<HTMLElement>(`[data-dock-slot="${focusSlot}"] .dock-item`)?.focus();
    setFocusSlot(null);
  }, [focusSlot, links]);

  // The Undo offer after a delete lasts a few seconds.
  useEffect(() => {
    if (!removed) return;
    const timer = setTimeout(() => setRemoved(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [removed]);

  const closeForm = useCallback(() => setForm(null), []);

  const openForm = (which: 'add' | number) => setForm(which);

  /** Saves from the form; a returned message keeps the form open and shows it. */
  const saveLink = async (link: Pick<QuickLink, 'name' | 'url' | 'icon'>): Promise<string | undefined> => {
    const result =
      typeof form === 'number' ? await updateLink(form, { ...links[form]!, ...link }) : await addLink(link);
    if (result && !result.ok) return result.message;
    if (typeof form === 'number') {
      setMessage(`${link.name} saved`);
      setFocusSlot(form);
    }
    closeForm();
    return undefined;
  };

  const onFormClose = useCallback(
    (how: 'escape' | 'other') => {
      const editedSlot = typeof form === 'number' ? form : null;
      closeForm();
      if (how !== 'escape') return;
      if (editedSlot === null) addButtonRef.current?.focus();
      else setFocusSlot(editedSlot);
    },
    [form, closeForm],
  );

  const formOpen = form !== null;
  const formWasOpen = useRef(false);
  useEffect(() => {
    // Closing (Add, Cancel, Escape, a click outside) must not strand keyboard focus on <body>.
    if (!formOpen && formWasOpen.current) {
      const active = document.activeElement;
      if (!active || active === document.body) addButtonRef.current?.focus();
    }
    formWasOpen.current = formOpen;
  }, [formOpen]);

  const openMenu = (index: number, trigger: HTMLButtonElement, keyboard: boolean) => {
    // A click on the trigger of the menu that light-dismiss just closed means "close", not "reopen".
    if (menuJustClosed.current === index) return;
    menuTrigger.current = trigger;
    setMenu({ index, keyboard });
    (menuRef.current?.showPopover as ShowPopover | undefined)?.call(menuRef.current, { source: trigger });
  };

  const onMenuClosed = () => {
    menuJustClosed.current = menu?.index ?? -1;
    setTimeout(() => (menuJustClosed.current = -1), 300);
    setMenu(null);
    const active = document.activeElement;
    if (!active || active === document.body || menuRef.current?.contains(active)) menuTrigger.current?.focus();
  };

  type ActionId = 'edit' | 'left' | 'right' | 'rearrange' | 'delete';
  const menuActions = (index: number): MenuAction<ActionId>[] => [
    { id: 'edit', label: 'Edit' },
    { id: 'left', label: 'Move left', disabled: index === 0 },
    { id: 'right', label: 'Move right', disabled: index === links.length - 1 },
    ...(editing ? [] : [{ id: 'rearrange' as const, label: 'Rearrange links' }]),
    { id: 'delete', label: 'Delete', danger: true },
  ];

  const runAction = (id: string) => {
    const index = menu?.index;
    const link = index === undefined ? undefined : links[index];
    menuTrigger.current?.focus();
    menuRef.current?.hidePopover?.();
    setMenu(null);
    if (index === undefined || !link) return;
    if (id === 'edit') openForm(index);
    else if (id === 'left') move(index, index - 1, true);
    else if (id === 'right') move(index, index + 1, true);
    else if (id === 'rearrange') {
      setEditing(true);
      setFocusSlot(index);
      setMessage('Rearranging links. Use the arrow keys to move a link; Escape or Done to finish.');
    } else if (id === 'delete') {
      afterSave(removeLink(index), (result) => {
        if (result && !result.ok) {
          setMessage(result.message);
          return;
        }
        setRemoved({ link, index });
        setMessage(`${link.name} deleted. Undo is available for a few seconds.`);
        setTimeout(() => undoRef.current?.focus(), 0);
      });
    }
  };

  const undoDelete = () => {
    if (!removed) return;
    const { index, link } = removed;
    afterSave(insertLink(index, link), (result) => {
      if (result && !result.ok) {
        setMessage(result.message);
        return;
      }
      setMessage(`${link.name} restored`);
      setFocusSlot(index);
      setRemoved(null);
    });
  };

  const onIconKey = (index: number) => (event: React.KeyboardEvent) => {
    if (!editing || (event.target as Element).closest('.dock-item-menu')) return;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -DOCK_ITEMS_PER_ROW, ArrowDown: DOCK_ITEMS_PER_ROW }[
      event.key
    ];
    if (step === undefined) return;
    event.preventDefault();
    move(index, index + step, true);
  };

  if (!settings.widgets.showLinks) return null;

  const total = links.length;

  return (
    <div
      ref={wrapperRef}
      className={`dock-wrapper${editing ? ' editing' : ''}${order ? ' dragging' : ''}`}
      style={{ '--dock-rows': rows.length } as React.CSSProperties}
    >
      <div ref={glassRef} className="dock-bar glass-dock">
        {total === 0 && (
          // Empty state: keep the dock (and its add button) visible
          // instead of vanishing, which left no way to add a first link here.
          <p className="dock-empty">No links yet. Use + to add one.</p>
        )}
        <div
          className="dock-rows"
          ref={rowsRef}
          hidden={total === 0}
          role={editing ? 'group' : undefined}
          aria-label={editing ? 'Rearrange quick links' : undefined}
          onClickCapture={(e) => {
            // In edit mode, and on the click that ends a hold, an icon does not open its link.
            if ((editing || swallowClick()) && (e.target as Element).closest('.dock-item')) e.preventDefault();
          }}
        >
          {rows.map((row, rowIndex) => (
            <div key={rowIndex} className="dock-row">
              {row.map(({ link, index }, i) => {
                const slot = rowIndex * DOCK_ITEMS_PER_ROW + i;
                return (
                  <div
                    key={keys[index]}
                    className={`dock-item-wrapper${ghost?.index === index ? ' lifted' : ''}`}
                    data-dock-slot={slot}
                    onPointerDown={pressIcon(index)}
                    onKeyDown={onIconKey(index)}
                    onContextMenu={(e) => editing && e.preventDefault()}
                  >
                    <DockItem
                      link={link}
                      menuOpen={menu?.index === index}
                      siteIcons={siteIcons}
                      position={editing ? `position ${slot + 1} of ${total}` : undefined}
                      onMenu={(trigger, keyboard) => openMenu(index, trigger, keyboard)}
                    />
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {!editing && rows.length > 1 && (
        <div className="dock-page-indicator">
          {rows.map((_, i) => (
            <button
              type="button"
              key={i}
              className={`dock-page-dot${i === activeRow ? ' active' : ''}`}
              onClick={() => scrollToRow(i)}
              aria-label={`Go to row ${i + 1}`}
            />
          ))}
        </div>
      )}

      {editing ? (
        <button type="button" className="dock-done" onClick={leaveEditing}>
          Done
        </button>
      ) : (
        total < MAX_LINKS && (
          <button
            ref={addButtonRef}
            type="button"
            className="dock-add"
            aria-label="Add link"
            aria-expanded={form === 'add'}
            onClick={(e) => {
              e.stopPropagation();
              if (form === 'add') closeForm();
              else openForm('add');
            }}
          >
            <Plus size={18} aria-hidden="true" />
          </button>
        )
      )}

      {removed && (
        <p className="dock-undo glass-panel">
          <bdi>{removed.link.name}</bdi> deleted.{' '}
          <button ref={undoRef} type="button" className="dock-undo-btn" onClick={undoDelete}>
            Undo
          </button>
        </p>
      )}

      <DockLinkForm
        mode={form}
        initial={typeof form === 'number' ? links[form] : undefined}
        onSubmit={saveLink}
        onClose={onFormClose}
      />

      <LinkMenu
        ref={menuRef}
        label={menu ? `Options for ${links[menu.index]?.name ?? 'link'}` : 'Link options'}
        actions={menu && links[menu.index] ? menuActions(menu.index) : []}
        onSelect={runAction}
        focusFirst={!!menu?.keyboard}
        onClosed={onMenuClosed}
      />

      {ghost && links[ghost.index] && (
        <div className="dock-ghost" style={{ left: ghost.x, top: ghost.y }} aria-hidden="true">
          <DockIcon link={links[ghost.index]!} siteIcons={siteIcons} />
        </div>
      )}

      <p className="sr-only" role="status">
        {message}
      </p>
    </div>
  );
}
