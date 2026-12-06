import { useState, type CSSProperties, type KeyboardEvent } from 'react';

interface SliderProps {
  value: number;
  min?: number;
  max: number;
  step?: number;
  /** Accessible name. */
  label: string;
  /** What a screen reader says for a value, e.g. "1:05 of 3:20". Defaults to the number. */
  valueText?: (value: number) => string;
  disabled?: boolean;
  /** Why it is disabled, shown as a tooltip. */
  disabledReason?: string;
  className?: string;
  /** Called once when a drag or a key press ends, not on every step. */
  onCommit: (value: number) => void;
  /** Called on every step while it is held (a live preview), and with null when the hold ends. */
  onPreview?: (value: number | null) => void;
}

const COMMIT_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

/**
 * A native range input: pointer drag, click, keyboard and direction (it
 * mirrors itself in RTL) come with the element. While the user holds it,
 * it shows their value and ignores `value` updates, so a ticking clock or
 * a poll cannot pull the thumb away; `onCommit` fires when they let go.
 */
export function Slider({
  value,
  min = 0,
  max,
  step = 1,
  label,
  valueText,
  disabled = false,
  disabledReason,
  className = '',
  onCommit,
  onPreview,
}: SliderProps) {
  const [draft, setDraft] = useState<number | null>(null);
  const shown = Math.min(max, Math.max(min, draft ?? value));
  const fill = max > min ? ((shown - min) / (max - min)) * 100 : 0;

  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    onPreview?.(null);
    onCommit(draft);
  };

  return (
    <input
      type="range"
      className={`slider ${className}`.trim()}
      style={{ '--slider-fill': `${fill}%` } as CSSProperties}
      min={min}
      max={max}
      step={step}
      value={shown}
      aria-label={label}
      aria-valuetext={valueText?.(shown)}
      aria-disabled={disabled}
      title={disabled ? disabledReason : undefined}
      onChange={(e) => {
        if (disabled) return;
        setDraft(Number(e.target.value));
        onPreview?.(Number(e.target.value));
      }}
      onPointerUp={commit}
      onKeyUp={(e: KeyboardEvent) => {
        if (COMMIT_KEYS.has(e.key)) commit();
      }}
      onBlur={commit}
    />
  );
}
