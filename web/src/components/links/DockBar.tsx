import { useState, useEffect, useRef, useCallback, useId } from 'react';
import { Plus, X } from 'lucide-react';
import { useLinks } from '../../hooks/useLinks';
import { useDockReorder } from '../../hooks/useDockReorder';
import { useSettings } from '../../contexts/SettingsContext';
import { DockIcon, DockItem } from './DockItem';
import { LinkMenu, type MenuAction } from './LinkMenu';
import { isValidUrl } from '../../utils/url';
import { useLiquidGlass } from '../../hooks/useLiquidGlass';
import { DOCK_ITEMS_PER_ROW, describePosition } from '../../lib/quick-links';
import type { QuickLink } from '../../types/settings';
import '../ui/feedback.css';

const ROW_HEIGHT = 44;
const MAX_ROWS = 3;
const MAX_LINKS = MAX_ROWS * DOCK_ITEMS_PER_ROW;
const UNDO_MS = 8000;

// Smooth scrolling is motion: honour prefers-reduced-motion (WCAG 2.3.3).
function scrollBehavior(): ScrollBehavior {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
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
  const [form, setForm] = useState<'add' | number | null>(null);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [urlError, setUrlError] = useState('');
  const [editing, setEditing] = useState(false);
  const [menu, setMenu] = useState<{ index: number; keyboard: boolean } | null>(null);
  const [removed, setRemoved] = useState<{ link: QuickLink; index: number } | null>(null);
  const [message, setMessage] = useState('');
  const [focusSlot, setFocusSlot] = useState<number | null>(null);
  const [activeRow, setActiveRow] = useState(0);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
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
  const nameId = useId();
  const urlId = useId();
  const urlErrorId = useId();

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
  const seen = new Map<string, number>();
  const keys = links.map((l) => {
    const n = seen.get(l.url) ?? 0;
    seen.set(l.url, n + 1);
    return `${l.url}#${n}`;
  });
  const rows: (typeof shown)[] = [];
  for (let i = 0; i < shown.length; i += DOCK_ITEMS_PER_ROW) rows.push(shown.slice(i, i + DOCK_ITEMS_PER_ROW));

  const scrollToRow = useCallback((index: number) => {
    rowsRef.current?.scrollTo?.({ top: index * ROW_HEIGHT, behavior: scrollBehavior() });
  }, []);

  // Track which row is visible based on scroll position
  useEffect(() => {
    const el = rowsRef.current;
    if (!el) return;
    const onScroll = () => {
      setActiveRow(Math.round(el.scrollTop / ROW_HEIGHT));
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  // Intercept wheel events to move exactly one row at a time (not in edit mode: every row is shown).
  useEffect(() => {
    const el = rowsRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (editingRef.current) return;
      e.preventDefault();
      const direction = e.deltaY > 0 ? 1 : -1;
      setActiveRow((prev) => {
        const next = Math.max(0, Math.min(rows.length - 1, prev + direction));
        rowsRef.current?.scrollTo({ top: next * ROW_HEIGHT, behavior: scrollBehavior() });
        return next;
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [rows.length]);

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
      if (formRef.current?.contains(document.activeElement)) return;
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

  const closeForm = useCallback(() => {
    setName('');
    setUrl('');
    setUrlError('');
    setForm(null);
  }, []);

  const openForm = (which: 'add' | number) => {
    const link = typeof which === 'number' ? links[which] : undefined;
    setName(link?.name ?? '');
    setUrl(link?.url ?? '');
    setUrlError('');
    setForm(which);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUrl = url.trim();
    const trimmedName = name.trim();
    if (!trimmedUrl) return;
    const destination = /^[a-z][a-z0-9+.-]*:/i.test(trimmedUrl) ? trimmedUrl : `https://${trimmedUrl}`;
    if (!isValidUrl(destination)) {
      setUrlError('Enter a valid HTTP or HTTPS URL.');
      return;
    }
    const link = {
      name: trimmedName || new URL(destination).hostname.replace(/^www\./, ''),
      url: destination,
      icon: '',
    };
    if (typeof form === 'number') {
      updateLink(form, { ...links[form]!, ...link });
      setMessage(`${link.name} saved`);
      setFocusSlot(form);
    } else {
      addLink(link);
    }
    closeForm();
  };

  const formOpen = form !== null;
  const formWasOpen = useRef(false);
  useEffect(() => {
    if (formOpen) {
      setTimeout(() => nameInputRef.current?.focus(), 50);
    } else if (formWasOpen.current) {
      // Closing (Add, Cancel, Escape) must not strand keyboard focus on <body>.
      const active = document.activeElement;
      if (!active || active === document.body) addButtonRef.current?.focus();
    }
    formWasOpen.current = formOpen;
  }, [formOpen]);

  useEffect(() => {
    if (!formOpen) return;
    function handleClick(e: MouseEvent) {
      if (formRef.current && !formRef.current.contains(e.target as Node)) closeForm();
    }
    // Added after the click that opened the form has finished bubbling.
    const timer = setTimeout(() => document.addEventListener('click', handleClick));
    return () => {
      clearTimeout(timer);
      document.removeEventListener('click', handleClick);
    };
  }, [formOpen, closeForm]);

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
      removeLink(index);
      setRemoved({ link, index });
      setMessage(`${link.name} deleted. Undo is available for a few seconds.`);
      setTimeout(() => undoRef.current?.focus(), 0);
    }
  };

  const undoDelete = () => {
    if (!removed) return;
    insertLink(removed.index, removed.link);
    setMessage(`${removed.link.name} restored`);
    setFocusSlot(removed.index);
    setRemoved(null);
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
          {removed.link.name} deleted.{' '}
          <button ref={undoRef} type="button" className="dock-undo-btn" onClick={undoDelete}>
            Undo
          </button>
        </p>
      )}

      <form
        ref={formRef}
        className={`dock-form-panel glass-panel${formOpen ? ' open' : ''}`}
        inert={!formOpen}
        aria-label={typeof form === 'number' ? 'Edit link' : 'Add a link'}
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        onKeyDown={(e) => {
          if (formOpen && e.key === 'Escape') {
            e.stopPropagation();
            const editedSlot = typeof form === 'number' ? form : null;
            closeForm();
            if (editedSlot === null) addButtonRef.current?.focus();
            else setFocusSlot(editedSlot);
          }
        }}
      >
        <button
          type="button"
          className="dock-form-close"
          onClick={closeForm}
          aria-label={typeof form === 'number' ? 'Cancel editing the link' : 'Cancel adding a link'}
        >
          <X size={16} />
        </button>
        <label htmlFor={nameId} className="sr-only">
          Link name
        </label>
        <input
          ref={nameInputRef}
          id={nameId}
          className="dock-form-input glass-input"
          type="text"
          placeholder="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <label htmlFor={urlId} className="sr-only">
          Link URL
        </label>
        <input
          id={urlId}
          className="dock-form-input glass-input"
          type="text"
          inputMode="url"
          spellCheck={false}
          autoCapitalize="off"
          placeholder="https://..."
          aria-invalid={!!urlError}
          aria-describedby={urlError ? urlErrorId : undefined}
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            setUrlError('');
          }}
        />
        {urlError && (
          <p id={urlErrorId} role="alert" className="auth-field-error">
            {urlError}
          </p>
        )}
        <button type="submit" className="dock-form-submit">
          {typeof form === 'number' ? 'Save' : 'Add'}
        </button>
      </form>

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
          <DockIcon link={links[ghost.index]!} />
        </div>
      )}

      <p className="sr-only" role="status">
        {message}
      </p>
    </div>
  );
}
