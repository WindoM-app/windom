import type { RefObject } from 'react';
import { ChevronDown } from 'lucide-react';
import { ENGINE_LABELS, ENGINE_LIST } from '../../lib/search-engines';
import type { Settings } from '../../types/settings';

type Engine = Settings['general']['searchEngine'];

interface Props {
  engine: Engine;
  open: boolean;
  pillRef: RefObject<HTMLButtonElement | null>;
  onToggle: () => void;
  onChoose: (engine: Engine) => void;
}

/** The search engine pill and the list it opens. */
export function EnginePicker({ engine, open, pillRef, onToggle, onChoose }: Props) {
  return (
    <div className="search-engine-pill-wrapper">
      <button
        ref={pillRef}
        className="search-engine-pill"
        onClick={onToggle}
        type="button"
        aria-expanded={open}
        aria-label="Choose search engine"
      >
        {ENGINE_LABELS[engine] ?? 'Google'}
        <ChevronDown size={11} strokeWidth={2} />
      </button>
      {open && (
        <div className="search-engine-popover">
          {ENGINE_LIST.map((eng) => (
            <button
              key={eng}
              className={`search-engine-option${engine === eng ? ' active' : ''}`}
              aria-pressed={engine === eng}
              // Keeps the input from blurring on a pointer press; the
              // choice itself is on click, so Enter and Space work too.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onChoose(eng)}
              type="button"
            >
              {ENGINE_LABELS[eng]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
