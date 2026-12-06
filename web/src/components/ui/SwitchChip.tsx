import { Check } from 'lucide-react';
import type { ReactNode } from 'react';

interface Props {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Shown while off; on, a check takes its place. */
  icon?: ReactNode;
  className?: string;
}

/** An on/off choice as a chip: a switch (role, aria-checked), filled with a check when on. */
export function SwitchChip({ label, checked, onChange, icon, className = '' }: Props) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={`switch-chip ${className}`.trim()}
      onClick={() => onChange(!checked)}
    >
      {checked ? <Check size={14} aria-hidden="true" /> : icon}
      <span>{label}</span>
    </button>
  );
}
