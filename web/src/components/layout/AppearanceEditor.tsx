import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronsDown,
  ChevronsUp,
  Droplet,
  Droplets,
  Grip,
  Layers,
  Square,
  SquareDashed,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { WIDGETS, type GridItem } from '../../lib/dashboard-grid';
import {
  EFFECTS,
  MAX_SHADOW,
  SURFACES,
  defaultColour,
  defaultSurface,
  normaliseAp,
  radiusOf,
  type Effect,
  type ItemAppearance,
  type Surface,
} from '../../lib/grid-engine/appearance';
import { Z_MAX, Z_MIN, isLayered } from '../../lib/grid-engine/layers';
import { useLiquidGlass } from '../../hooks/useLiquidGlass';
import { ColourField } from '../ui/ColourField';
import { Collapse, Disclosure } from '../ui/Disclosure';
import { RadiusControl } from '../ui/RadiusControl';
import { Segmented } from '../ui/Segmented';
import { SwitchChip } from '../ui/SwitchChip';
import { MODE_WIDGETS, type SizeMode, type SizeModes } from '../../lib/grid-engine/modes';
import { SizeModesEditor } from './SizeModesEditor';

interface Props {
  item: GridItem;
  /** The control that opened it: the popover hangs from its tile. */
  anchor: HTMLElement;
  /** The cleaned appearance, or undefined for none (the widget's own look). */
  onChange: (ap: ItemAppearance | undefined) => void;
  /** Float the tile over others, and where in the stack (#639). */
  onLayer: (patch: { ov?: boolean; z?: number }) => void;
  /** Size modes (#647), for the widgets that have them; `onPreview` names the mode being edited. */
  onModes?: (m: SizeModes | undefined) => void;
  onPreview?: (mode: SizeMode | null) => void;
  onClose: () => void;
}

const WIDTH = 320;
const GAP = 12;
/** Height kept clear at the bottom for the edit toolbar. */
const STRIP = 72;
/** How long it takes to leave (reduced motion: a quick fade). */
const LEAVE_MS = 180;
const LEAVE_REDUCED_MS = 100;
const SETTLE_MS = 120;
const HAS_COLOUR: ReadonlySet<Surface> = new Set(['t', 'o', 's']);

const SURFACE_ICONS: Record<Surface, ReactElement> = {
  g: <Layers size={16} aria-hidden="true" />,
  t: <Droplet size={16} aria-hidden="true" />,
  o: <Square size={16} aria-hidden="true" />,
  c: <SquareDashed size={16} aria-hidden="true" />,
  s: <Square size={16} fill="currentColor" aria-hidden="true" />,
};
const SURFACE_OPTIONS = SURFACES.map((s) => ({ ...s, icon: SURFACE_ICONS[s.id] }));
const EFFECT_ICONS: Record<Effect, ReactElement> = {
  b: <Droplets size={14} aria-hidden="true" />,
  n: <Grip size={14} aria-hidden="true" />,
  g: <Sun size={14} aria-hidden="true" />,
  i: <Sparkles size={14} aria-hidden="true" />,
};
const SHADOW_OPTIONS = [
  { id: '0', label: 'Off' },
  { id: '1', label: 'S' },
  { id: '2', label: 'M' },
  { id: '3', label: 'L' },
] as const;

type Placement = { x: number; y: number; side: 'left' | 'right' | 'edge'; caret: number };

const reduced = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Where the popover sits: beside its tile, on the side with room (so the tile
 * and its size-mode outline stay in view), its caret pointing at the tile. A
 * tile too wide for either side sends it to the screen edge away from the tile.
 */
function place(anchor: HTMLElement, height: number): Placement {
  const tile = anchor.closest('.grid-edit-tile')?.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const clampY = (y: number) => Math.max(GAP, Math.min(y, vh - height - STRIP));
  if (tile && tile.width > 0) {
    const middle = tile.top + tile.height / 2;
    const y = clampY(middle - height / 2);
    const caret = Math.max(24, Math.min(middle - y, height - 24));
    const roomRight = vw - tile.right - GAP * 2 - WIDTH;
    const roomLeft = tile.left - GAP * 2 - WIDTH;
    if (roomRight >= 0 || roomLeft >= 0) {
      const right = roomRight >= roomLeft;
      return { x: right ? tile.right + GAP : tile.left - GAP - WIDTH, y, side: right ? 'right' : 'left', caret };
    }
    // Over the canvas, on the side away from the tile.
    const onLeft = tile.left + tile.width / 2 > vw / 2;
    return { x: onLeft ? GAP : vw - WIDTH - GAP, y, side: 'edge', caret };
  }
  const a = anchor.getBoundingClientRect();
  const below = a.bottom + GAP;
  return {
    x: Math.max(GAP, Math.min(a.right - WIDTH, vw - WIDTH - GAP)),
    y: below + height > vh ? Math.max(GAP, a.top - GAP - height) : below,
    side: 'edge',
    caret: 0,
  };
}

/**
 * A tile's appearance (#635): surface, colour, corners, shadow, effects, layer
 * and size modes, for the one tile. A non-modal dialog of Liquid Glass hung
 * beside its tile: Tab stays in it, Escape closes it (and only it, not edit
 * mode) and focus goes back to where it came from. Keys never reach the tile,
 * whose arrows would move it. The rarely used parts are disclosures, closed.
 */
export function AppearanceEditor({ item, anchor, onChange, onLayer, onModes, onPreview, onClose }: Props) {
  const label = WIDGETS[item.i].label;
  const shell = useRef<HTMLDivElement>(null);
  useLiquidGlass<HTMLDivElement>('panel', shell);
  const opener = useRef<Element | null>(document.activeElement);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  const [at, setAt] = useState<Placement>({ x: GAP, y: GAP, side: 'edge', caret: 0 });
  const [placed, setPlaced] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [openFx, setOpenFx] = useState(false);
  const [openLayer, setOpenLayer] = useState(false);

  const ap = normaliseAp(item.ap, item.i) ?? {};
  const surface = ap.s ?? defaultSurface(item.i);
  const change = (patch: Partial<ItemAppearance>) => onChange(normaliseAp({ ...ap, ...patch }, item.i));

  // Leaving takes a moment; moving to another tile's controls cancels it.
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const requestClose = useCallback(() => {
    if (leaveTimer.current) return;
    setLeaving(true);
    leaveTimer.current = setTimeout(() => close.current(), reduced() ? LEAVE_REDUCED_MS : LEAVE_MS);
  }, []);
  useEffect(() => {
    clearTimeout(leaveTimer.current);
    leaveTimer.current = undefined;
    setLeaving(false);
  }, [anchor]);
  useEffect(() => () => clearTimeout(leaveTimer.current), []);

  const reposition = useCallback(() => setAt(place(anchor, shell.current?.offsetHeight ?? 0)), [anchor]);
  useLayoutEffect(() => {
    reposition();
  }, [reposition]);
  useEffect(() => {
    const t = setTimeout(() => setPlaced(true), 60);
    return () => clearTimeout(t);
  }, []);

  // The tile moves while it is dragged and resized (react-grid-layout rewrites its style every frame):
  // follow it once it settles, not per frame, and let the translate transition do the travel.
  useEffect(() => {
    const tile = anchor.closest('.grid-edit-tile');
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = () => {
      clearTimeout(timer);
      timer = setTimeout(reposition, SETTLE_MS);
    };
    const watchStyle = typeof MutationObserver === 'undefined' ? undefined : new MutationObserver(settle);
    if (tile) watchStyle?.observe(tile, { attributes: true, attributeFilter: ['style'] });
    const watchSize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(settle);
    if (shell.current) watchSize?.observe(shell.current);
    window.addEventListener('resize', settle);
    return () => {
      clearTimeout(timer);
      watchStyle?.disconnect();
      watchSize?.disconnect();
      window.removeEventListener('resize', settle);
    };
  }, [anchor, reposition]);

  useEffect(() => {
    shell.current?.querySelector<HTMLElement>('input[type="radio"]:checked')?.focus();
    const back = opener.current;
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !shell.current?.contains(e.target) && !anchor.contains(e.target)) requestClose();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      if (back instanceof HTMLElement && back.isConnected) back.focus();
    };
  }, [anchor, requestClose]);

  // A live preview while a slider is held: the tile's own corner variable, set outside React and put back
  // at the end, so the one commit that follows is one undo step.
  const held = useRef<{ tile: HTMLElement; was: string } | null>(null);
  const restore = useCallback(() => {
    const h = held.current;
    if (!h) return;
    if (h.was === '') h.tile.style.removeProperty('--ap-rr');
    else h.tile.style.setProperty('--ap-rr', h.was);
    held.current = null;
  }, []);
  const previewRadius = (rr: number | null) => {
    if (rr === null) return restore();
    if (!held.current) {
      const tile = anchor.closest<HTMLElement>('.grid-edit-tile');
      if (!tile) return;
      held.current = { tile, was: tile.style.getPropertyValue('--ap-rr') };
    }
    held.current.tile.style.setProperty('--ap-rr', String(rr));
  };
  useEffect(() => restore, [restore]);

  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Escape') requestClose();
  };
  const toggle = (id: Effect) =>
    change({ e: ap.e?.includes(id) ? ap.e.filter((x) => x !== id) : [...(ap.e ?? []), id] });

  const floating = isLayered(item);
  const z = item.z ?? 0;
  const fx = ap.e ?? [];

  return createPortal(
    <div
      ref={shell}
      className="appearance-editor glass-panel"
      role="dialog"
      aria-label={`${label} appearance`}
      data-side={at.side}
      data-placed={placed || undefined}
      data-leaving={leaving || undefined}
      style={{ translate: `${at.x}px ${at.y}px`, width: WIDTH, '--caret-y': `${at.caret}px` } as CSSProperties}
      onKeyDown={onKeyDown}
    >
      {at.side !== 'edge' && <span className="ae-caret" aria-hidden="true" />}
      <header className="ae-header">
        <h2 className="ae-title">{label}</h2>
        <button
          type="button"
          className="ae-reset"
          aria-disabled={!item.ap}
          title={item.ap ? "Put this widget's look back to its default" : 'Already the default look'}
          onClick={() => item.ap && onChange(undefined)}
        >
          Reset
          {item.ap && <span className="ae-dot" role="img" aria-label="changed" />}
        </button>
        <button type="button" className="ae-close" aria-label="Close" title="Close (Esc)" onClick={requestClose}>
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      <div className="ae-scroll">
        <section className="ae-section" aria-labelledby="ae-look">
          <h3 className="ae-section-title" id="ae-look">
            Look
          </h3>
          <div className="ae-colour">
            <Segmented
              label="Surface"
              stacked
              value={surface}
              options={SURFACE_OPTIONS}
              onChange={(s) => change({ s })}
            />
            <Collapse open={HAS_COLOUR.has(surface)}>
              <ColourField label="Colour" value={ap.c ?? defaultColour(surface)} onChange={(c) => change({ c })} />
            </Collapse>
          </div>
        </section>
        <section className="ae-section" aria-labelledby="ae-shape">
          <h3 className="ae-section-title" id="ae-shape">
            Shape
          </h3>
          <RadiusControl
            value={radiusOf(ap)}
            onChange={(rr) => change({ rr, r: undefined })}
            onPreview={previewRadius}
          />
          <Segmented
            label="Shadow"
            value={String(ap.sh ?? 0)}
            options={SHADOW_OPTIONS.slice(0, MAX_SHADOW + 1)}
            onChange={(sh) => change({ sh: Number(sh) })}
          />
        </section>
        <Disclosure
          title="Effects"
          open={openFx}
          onToggle={setOpenFx}
          count={fx.length}
          summary={
            fx.length
              ? EFFECTS.filter((f) => fx.includes(f.id))
                  .map((f) => f.label)
                  .join(', ')
              : 'None'
          }
        >
          <div className="ae-chips" role="group" aria-label="Effects">
            {EFFECTS.map((f) => (
              <SwitchChip
                key={f.id}
                label={f.label}
                icon={EFFECT_ICONS[f.id]}
                checked={fx.includes(f.id)}
                onChange={() => toggle(f.id)}
              />
            ))}
          </div>
        </Disclosure>
        <Disclosure
          title="Layer"
          open={openLayer}
          onToggle={setOpenLayer}
          summary={floating ? `Floats above, layer ${z}` : 'In the grid'}
        >
          <SwitchChip
            className="ae-wide"
            label="Float above"
            checked={floating}
            onChange={(on) => onLayer({ ov: on })}
          />
          <Collapse open={floating}>
            <div className="ec-row">
              <span className="ec-label">Order</span>
              <div className="ec-pair" role="group" aria-label="Layer order">
                <button
                  type="button"
                  className="ec-pair-btn"
                  aria-disabled={z <= Z_MIN}
                  onClick={() => z > Z_MIN && onLayer({ z: z - 1 })}
                >
                  <ChevronsDown size={14} aria-hidden="true" />
                  Back
                </button>
                <button
                  type="button"
                  className="ec-pair-btn"
                  aria-disabled={z >= Z_MAX}
                  onClick={() => z < Z_MAX && onLayer({ z: z + 1 })}
                >
                  <ChevronsUp size={14} aria-hidden="true" />
                  Forward
                </button>
              </div>
            </div>
            <p className="ec-hint" aria-live="polite">
              {z <= Z_MIN ? 'Already at the back.' : z >= Z_MAX ? 'Already at the front.' : `Layer ${z}.`}
            </p>
          </Collapse>
        </Disclosure>
        {onModes && onPreview && MODE_WIDGETS.includes(item.i) && (
          <SizeModesEditor item={item} onChange={onModes} onPreview={onPreview} />
        )}
      </div>
    </div>,
    document.body,
  );
}
