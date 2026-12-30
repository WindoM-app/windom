import { useEffect, useState } from 'react';
import type { GridItem } from '../../lib/dashboard-grid';
import {
  ANCHORS,
  DEFAULT_ANCHOR,
  MAX_GROW,
  normaliseModes,
  type SizeMode,
  type SizeModes,
} from '../../lib/grid-engine/modes';
import { Disclosure } from '../ui/Disclosure';
import { Stepper } from '../ui/Stepper';
import { Tabs, type TabItem } from '../ui/Tabs';

interface Props {
  item: GridItem;
  /** The cleaned size modes, or undefined for one size. */
  onChange: (m: SizeModes | undefined) => void;
  /** The mode being edited, so the editor can outline its cells; null when this closes. */
  onPreview: (mode: SizeMode | null) => void;
}

const TABS: readonly TabItem<SizeMode>[] = [
  { id: 'rest', label: 'Rest' },
  { id: 'hover', label: 'Hover' },
  { id: 'open', label: 'Open' },
];

const ANCHOR_NAMES: Record<string, string> = {
  n: 'top',
  s: 'bottom',
  w: 'left',
  e: 'right',
  c: 'centre',
};
const anchorName = (an: string) => (an === 'c' ? 'centre' : [...an].map((c) => ANCHOR_NAMES[c]).join(' '));

/** "11×21, +2 wider on hover": the tile's size and what each mode adds, in a line. */
export function modesSummary(item: GridItem, m: SizeModes): string {
  const adds = (grow: [number, number] | undefined, when: string) => {
    const [w, h] = grow ?? [0, 0];
    const parts = [w > 0 ? `+${w} wider` : '', h > 0 ? `+${h} taller` : ''].filter(Boolean);
    return parts.length ? `${parts.join(', ')} ${when}` : '';
  };
  const extra = [adds(m.h, 'on hover'), adds(m.o, 'when open')].filter(Boolean);
  return [`${item.w}×${item.h}`, ...extra].join(', ');
}

/**
 * A tile's size modes (#647): what it is at rest (the tile), how many cells it
 * gains on hover, and how many when opened, and the corner or edge it grows
 * from. A disclosure, closed until wanted; while it is open edit mode outlines
 * the mode being edited.
 */
export function SizeModesEditor({ item, onChange, onPreview }: Props) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<SizeMode>('rest');
  useEffect(() => {
    onPreview(open ? tab : null);
    return () => onPreview(null);
  }, [open, tab, onPreview]);

  const m = normaliseModes(item.m) ?? {};
  const an = m.an ?? DEFAULT_ANCHOR;
  const set = (patch: SizeModes) => onChange(normaliseModes({ ...m, ...patch }));
  const grow = (mode: 'h' | 'o'): [number, number] => m[mode] ?? (mode === 'o' ? (m.h ?? [0, 0]) : [0, 0]);

  return (
    <Disclosure title="Size modes" open={open} onToggle={setOpen} summary={modesSummary(item, m)}>
      <div className="size-modes-editor">
        <Tabs tabs={TABS} selected={tab} onSelect={setTab} label="Size mode" track panelClassName="size-modes-panel">
          {(id) =>
            id === 'rest' ? (
              <p className="ec-hint">
                {item.w} by {item.h} cells: the tile itself. Drag a side or corner to resize.
              </p>
            ) : (
              <>
                <p className="ec-hint">
                  {id === 'hover' ? 'Extra cells while the pointer is over it.' : 'Extra cells once clicked open.'}
                </p>
                {(['Wider', 'Taller'] as const).map((name, axis) => (
                  <div className="ec-row" key={name}>
                    <span className="ec-label">{name}</span>
                    <span className="ec-unit">cells</span>
                    <Stepper
                      label={`${id === 'hover' ? 'Hover' : 'Open'} ${name.toLowerCase()}`}
                      value={grow(id === 'hover' ? 'h' : 'o')[axis]}
                      min={0}
                      max={MAX_GROW}
                      steps={{ less: `Fewer cells ${name.toLowerCase()}`, more: `More cells ${name.toLowerCase()}` }}
                      onChange={(n) => {
                        const next: [number, number] = [...grow(id === 'hover' ? 'h' : 'o')];
                        next[axis] = n;
                        set(id === 'hover' ? { h: next } : { o: next });
                      }}
                    />
                  </div>
                ))}
                <div className="ec-row anchor-row">
                  <div className="anchor-copy">
                    <span className="ec-label">Grows from</span>
                    <span className="ec-caption" aria-live="polite">
                      {anchorName(an)}
                    </span>
                  </div>
                  <div className="size-modes-anchors" role="group" aria-label="Grows from">
                    {ANCHORS.map((a) => (
                      <button
                        key={a}
                        type="button"
                        className="size-modes-anchor"
                        aria-label={anchorName(a)}
                        title={anchorName(a)}
                        data-anchor={a}
                        aria-pressed={a === an}
                        onClick={() => set({ an: a })}
                      />
                    ))}
                  </div>
                </div>
              </>
            )
          }
        </Tabs>
      </div>
    </Disclosure>
  );
}
