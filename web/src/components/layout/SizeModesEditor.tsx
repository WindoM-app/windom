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

/**
 * A tile's size modes (#647): what it is at rest (the tile), how many cells it
 * gains on hover, and how many when opened, and the corner or edge it grows
 * from. Edit mode outlines the mode being edited.
 */
export function SizeModesEditor({ item, onChange, onPreview }: Props) {
  const [tab, setTab] = useState<SizeMode>('rest');
  useEffect(() => {
    onPreview(tab);
    return () => onPreview(null);
  }, [tab, onPreview]);

  const m = normaliseModes(item.m) ?? {};
  const an = m.an ?? DEFAULT_ANCHOR;
  const set = (patch: SizeModes) => onChange(normaliseModes({ ...m, ...patch }));
  const grow = (mode: 'h' | 'o'): [number, number] => m[mode] ?? (mode === 'o' ? (m.h ?? [0, 0]) : [0, 0]);

  return (
    <div className="size-modes-editor">
      <h3 className="appearance-name size-modes-title">Size when</h3>
      <Tabs tabs={TABS} selected={tab} onSelect={setTab} label="Size mode" className="size-modes-tabs">
        {(id) =>
          id === 'rest' ? (
            <p className="size-modes-hint">
              {item.w} by {item.h} cells: the tile itself. Drag its corner to resize.
            </p>
          ) : (
            <div className="size-modes-panel">
              <p className="size-modes-hint">
                {id === 'hover' ? 'Extra cells while the pointer is over it.' : 'Extra cells once clicked open.'}
              </p>
              {(['Wider', 'Taller'] as const).map((name, axis) => (
                <div className="appearance-row" key={name}>
                  <span className="appearance-name">{name}</span>
                  <span className="size-modes-unit">cells</span>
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
              <div className="appearance-row">
                <span className="appearance-name">
                  Grows from
                  <span className="size-modes-anchor-name">{anchorName(an)}</span>
                </span>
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
            </div>
          )
        }
      </Tabs>
    </div>
  );
}
