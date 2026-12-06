import { MAX_RR } from '../../lib/grid-engine/appearance';
import { Segmented } from './Segmented';
import { Slider } from './Slider';

interface Props {
  /** Corner radius, percent of the short side (0..100), or undefined for the widget's own. */
  value: number | undefined;
  onChange: (rr: number) => void;
}

const PRESETS = [
  { id: '0', label: 'Square' },
  { id: '12', label: 'Soft' },
  { id: '25', label: 'Round' },
  { id: '100', label: 'Circle' },
] as const;

/** One continuous corner radius: a slider for any value, presets for the common ones. */
export function RadiusControl({ value, onChange }: Props) {
  return (
    <div className="radius-control">
      <Segmented
        label="Corners"
        value={value === undefined ? '' : String(value)}
        options={PRESETS}
        onChange={(id) => onChange(Number(id))}
      />
      {/* Shown the way it is measured: 0 to 50% of the shorter side, where 50% is a full circle (or a pill). */}
      <Slider
        label="Corner radius, percent of the shorter side"
        value={Math.round((value ?? 0) / 2)}
        max={MAX_RR / 2}
        valueText={(v) => (v === MAX_RR / 2 ? '50 percent, fully round' : `${v} percent`)}
        onCommit={(v) => onChange(v * 2)}
      />
      <output className="radius-readout">{Math.round((value ?? 0) / 2)}% of the shorter side</output>
    </div>
  );
}
