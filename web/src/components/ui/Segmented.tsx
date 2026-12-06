import { useId, type CSSProperties, type ReactNode } from 'react';
import { useThumb } from './useThumb';

interface Props<T extends string> {
  label: string;
  value: T;
  options: readonly { id: T; label: string; icon?: ReactNode }[];
  onChange: (id: T) => void;
  /** Show the options as icons only (the label stays their accessible name). */
  iconOnly?: boolean;
  /** Icon above label, for a track of many options. */
  stacked?: boolean;
  /** Hide the visible label; it stays the group's accessible name. */
  hideLabel?: boolean;
  className?: string;
}

/**
 * One choice of a few: a single recessed track with a single sliding thumb.
 * The options are native radios, so the arrow keys, the single tab stop and
 * the screen reader's "n of m" come with the element; the thumb is a plain
 * decorative element that follows the chosen one (see useThumb).
 */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  iconOnly = false,
  stacked = false,
  hideLabel = false,
  className = '',
}: Props<T>) {
  const name = useId();
  const track = useThumb<HTMLDivElement>(value);
  return (
    <fieldset className={`segmented ${className}`.trim()}>
      <legend className={hideLabel ? 'sr-only' : 'ec-label'}>{label}</legend>
      <div
        ref={track}
        className="seg-track"
        data-stacked={stacked || undefined}
        data-icon-only={iconOnly || undefined}
        style={{ '--seg-n': options.length } as CSSProperties}
      >
        <span className="seg-thumb" aria-hidden="true" />
        {options.map((o) => (
          <label key={o.id} className="seg-option" data-on={value === o.id} title={iconOnly ? o.label : undefined}>
            <input
              type="radio"
              name={name}
              aria-label={iconOnly ? o.label : undefined}
              checked={value === o.id}
              onChange={() => onChange(o.id)}
            />
            {o.icon}
            {!iconOnly && <span className="seg-label">{o.label}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
