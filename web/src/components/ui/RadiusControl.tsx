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
  { id: '100', label: 'Pill' },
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
      <Slider
        label="Corner radius"
        value={value ?? 0}
        max={MAX_RR}
        valueText={(v) => `${v} percent`}
        onCommit={onChange}
      />
    </div>
  );
}
