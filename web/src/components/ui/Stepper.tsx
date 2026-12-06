import { Minus, Plus } from 'lucide-react';

interface Props {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  /** Names of the two buttons, when "less" and "more" do not say it ("Back", "Forward"). */
  steps?: { less: string; more: string };
}

/** A small whole number, less or more. */
export function Stepper({ label, value, min, max, onChange, steps }: Props) {
  const name = label.toLowerCase();
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button
        type="button"
        aria-label={steps?.less ?? `Less ${name}`}
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
      >
        <Minus size={14} aria-hidden="true" />
      </button>
      <output aria-live="polite">{value}</output>
      <button
        type="button"
        aria-label={steps?.more ?? `More ${name}`}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        <Plus size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
