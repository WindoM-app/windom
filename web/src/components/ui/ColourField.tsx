import { useEffect, useRef, useState } from 'react';
import { normaliseHex } from '../../lib/grid-engine/appearance';

interface Props {
  label: string;
  /** `#rrggbb`. */
  value: string;
  onChange: (hex: string) => void;
}

/** A colour picker is a stream of changes; one settles after this long. */
const SETTLE_MS = 200;

/**
 * A native colour input beside a hex field. A change is passed on when it
 * settles, so dragging in the picker is one step to undo, not hundreds.
 */
export function ColourField({ label, value, onChange }: Props) {
  const [text, setText] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  useEffect(() => setText(value), [value]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const settle = (hex: string) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => latest.current(hex), SETTLE_MS);
  };
  const typed = normaliseHex(text);
  const invalid = text !== '' && !typed;

  return (
    <div className="colour-field" role="group" aria-label={label}>
      <input
        type="color"
        aria-label={`${label} picker`}
        value={value}
        onChange={(e) => {
          setText(e.target.value);
          settle(e.target.value);
        }}
      />
      <input
        type="text"
        className="colour-field-hex"
        aria-label={`${label} hex`}
        aria-invalid={invalid}
        value={text}
        maxLength={7}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => {
          setText(e.target.value);
          const hex = normaliseHex(e.target.value);
          if (hex) settle(hex);
        }}
        onBlur={() => setText(typed ?? value)}
      />
    </div>
  );
}
