import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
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
import { ColourField } from '../ui/ColourField';
import { RadiusControl } from '../ui/RadiusControl';
import { Segmented } from '../ui/Segmented';
import { Stepper } from '../ui/Stepper';
import { MODE_WIDGETS, type SizeMode, type SizeModes } from '../../lib/grid-engine/modes';
import { SizeModesEditor } from './SizeModesEditor';

interface Props {
  item: GridItem;
  /** The control that opened it: the popover hangs from it. */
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

const WIDTH = 328;
const GAP = 8;
/** Height kept clear at the bottom for the edit toolbar. */
const STRIP = 72;
const HAS_COLOUR: ReadonlySet<Surface> = new Set(['t', 'o', 's']);

/**
 * A tile's appearance (#635): surface, colour, shadow and effects, for the one
 * tile. A non-modal dialog hung from its button: Tab stays in it, Escape
 * closes it (and only it, not edit mode) and focus goes back to where it
 * came from. Keys never reach the tile, whose arrows would move it.
 */
export function AppearanceEditor({ item, anchor, onChange, onLayer, onModes, onPreview, onClose }: Props) {
  const label = WIDGETS[item.i].label;
  const ref = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(document.activeElement);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  const [at, setAt] = useState<{ left: number; top: number }>({ left: GAP, top: GAP });

  const ap = normaliseAp(item.ap, item.i) ?? {};
  const surface = ap.s ?? defaultSurface(item.i);
  const change = (patch: Partial<ItemAppearance>) => onChange(normaliseAp({ ...ap, ...patch }, item.i));

  useLayoutEffect(() => {
    const a = anchor.getBoundingClientRect();
    const height = ref.current?.offsetHeight ?? 0;
    const tile = anchor.closest('.grid-edit-tile')?.getBoundingClientRect();
    if (tile && tile.width > 0) {
      // Beside the canvas, on the side away from the tile, so the tile and the outline of a size mode stay in view.
      const onLeft = tile.left + tile.width / 2 > window.innerWidth / 2;
      const middle = tile.top + tile.height / 2 - height / 2;
      setAt({
        left: onLeft ? GAP : window.innerWidth - WIDTH - GAP,
        top: Math.max(GAP, Math.min(middle, window.innerHeight - height - STRIP)),
      });
      return;
    }
    const below = a.bottom + GAP;
    setAt({
      left: Math.max(GAP, Math.min(a.right - WIDTH, window.innerWidth - WIDTH - GAP)),
      top: below + height > window.innerHeight ? Math.max(GAP, a.top - GAP - height) : below,
    });
  }, [anchor]);

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('input[type="radio"]:checked')?.focus();
    const back = opener.current;
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !ref.current?.contains(e.target) && !anchor.contains(e.target)) close.current();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      if (back instanceof HTMLElement && back.isConnected) back.focus();
    };
  }, [anchor]);

  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Escape') onClose();
  };
  const toggle = (id: Effect) =>
    change({ e: ap.e?.includes(id) ? ap.e.filter((x) => x !== id) : [...(ap.e ?? []), id] });

  return createPortal(
    <div
      ref={ref}
      className="appearance-editor"
      role="dialog"
      aria-label={`${label} appearance`}
      style={{ left: at.left, top: at.top, width: WIDTH }}
      onKeyDown={onKeyDown}
    >
      <Segmented label="Surface" value={surface} options={SURFACES} onChange={(s) => change({ s })} />
      {HAS_COLOUR.has(surface) && (
        <ColourField label="Colour" value={ap.c ?? defaultColour(surface)} onChange={(c) => change({ c })} />
      )}
      <RadiusControl value={radiusOf(ap)} onChange={(rr) => change({ rr, r: undefined })} />
      <div className="appearance-row">
        <span className="appearance-name">Shadow</span>
        <Stepper label="Shadow" value={ap.sh ?? 0} min={0} max={MAX_SHADOW} onChange={(sh) => change({ sh })} />
      </div>
      <div className="appearance-effects" role="group" aria-label="Effects">
        {EFFECTS.map((f) => (
          <button
            key={f.id}
            type="button"
            className="appearance-toggle"
            aria-pressed={ap.e?.includes(f.id) ?? false}
            onClick={() => toggle(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>
      <div className="appearance-effects appearance-layer" role="group" aria-label="Layer">
        <button
          type="button"
          className="appearance-toggle"
          aria-pressed={isLayered(item)}
          onClick={() => onLayer({ ov: !isLayered(item) })}
        >
          Float above other widgets
        </button>
      </div>
      {isLayered(item) && (
        <div className="appearance-row">
          <span className="appearance-name">Order</span>
          <Stepper
            label="Order"
            value={item.z ?? 0}
            min={Z_MIN}
            max={Z_MAX}
            steps={{ less: 'Back', more: 'Forward' }}
            onChange={(z) => onLayer({ z })}
          />
          <button
            type="button"
            className="appearance-toggle"
            disabled={(item.z ?? 0) <= Z_MIN}
            onClick={() => onLayer({ z: (item.z ?? 0) - 1 })}
          >
            Send back
          </button>
          <button
            type="button"
            className="appearance-toggle"
            disabled={(item.z ?? 0) >= Z_MAX}
            onClick={() => onLayer({ z: (item.z ?? 0) + 1 })}
          >
            Bring forward
          </button>
        </div>
      )}
      {onModes && onPreview && MODE_WIDGETS.includes(item.i) && (
        <SizeModesEditor item={item} onChange={onModes} onPreview={onPreview} />
      )}
      <button type="button" className="appearance-reset" disabled={!item.ap} onClick={() => onChange(undefined)}>
        Reset to default
      </button>
    </div>,
    document.body,
  );
}
