import { useState } from 'react';
import { MAX_RR } from '../../lib/grid-engine/appearance';
import { Segmented } from './Segmented';
import { Slider } from './Slider';

interface Props {
  /** Corner radius, percent of the short side (0..100), or undefined for the widget's own. */
  value: number | undefined;
  onChange: (rr: number) => void;
  /** The radius being dragged on the slider (percent 0..100), or null when the drag ends: a live preview on the tile. */
  onPreview?: (rr: number | null) => void;
}

/** A corner drawn at a radius: how round each preset is, at a glance. */
function Corner({ r }: { r: number }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d={`M2 15V${2 + r}A${r} ${r} 0 0 1 ${2 + r} 2H15`}
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

const PRESETS = [
  { id: '0', label: 'Square', icon: <Corner r={0} /> },
  { id: '12', label: 'Soft', icon: <Corner r={3} /> },
  { id: '25', label: 'Round', icon: <Corner r={7} /> },
  { id: '100', label: 'Circle', icon: <Corner r={13} /> },
] as const;

/** One continuous corner radius: presets for the common ones and a slider for any value, on one row with a live readout. */
export function RadiusControl({ value, onChange, onPreview }: Props) {
  const [live, setLive] = useState<number | null>(null);
  // Shown the way it is measured: 0 to 50% of the shorter side, where 50% is a full circle (or a pill).
  const percent = live ?? Math.round((value ?? 0) / 2);
  return (
    <div className="radius-control">
      <span className="ec-label" aria-hidden="true">
        Corners
      </span>
      <div className="radius-row">
        <Segmented
          label="Corners"
          iconOnly
          hideLabel
          value={value === undefined ? '' : String(value)}
          options={PRESETS}
          onChange={(id) => onChange(Number(id))}
        />
        <Slider
          label="Corner radius, percent of the shorter side"
          value={Math.round((value ?? 0) / 2)}
          max={MAX_RR / 2}
          valueText={(v) => (v === MAX_RR / 2 ? '50 percent, fully round' : `${v} percent`)}
          onPreview={(v) => {
            setLive(v);
            onPreview?.(v === null ? null : v * 2);
          }}
          onCommit={(v) => onChange(v * 2)}
        />
        <output className="ec-value" aria-hidden="true">
          {percent}%
        </output>
      </div>
    </div>
  );
}
