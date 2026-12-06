import { useId, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

interface CollapseProps {
  open: boolean;
  children: ReactNode;
  id?: string;
}

/**
 * Content that folds away: grid-template-rows 0fr to 1fr, so it animates its
 * own height without measuring. Closed, it is inert and hidden from assistive
 * technology, so nothing in it can take focus.
 */
export function Collapse({ open, children, id }: CollapseProps) {
  return (
    <div id={id} className="collapse" data-open={open} inert={!open} aria-hidden={!open}>
      <div className="collapse-inner">{children}</div>
    </div>
  );
}

interface Props {
  title: string;
  open: boolean;
  onToggle: (open: boolean) => void;
  /** One quiet line of what is set, shown while closed. */
  summary?: string;
  /** A count of what is switched on. */
  count?: number;
  children: ReactNode;
}

/** A section that is closed until wanted: a header button (title, summary, count, chevron) over a collapsing body. */
export function Disclosure({ title, open, onToggle, summary, count, children }: Props) {
  const panel = useId();
  return (
    <section className="disclosure" data-open={open}>
      <h3 className="disclosure-title">
        <button
          type="button"
          className="disclosure-head"
          aria-expanded={open}
          aria-controls={panel}
          onClick={() => onToggle(!open)}
        >
          <span className="disclosure-name">{title}</span>
          {count !== undefined && count > 0 && (
            <span className="disclosure-count" aria-label={`${count} on`}>
              {count}
            </span>
          )}
          {summary && !open && <span className="disclosure-summary">{summary}</span>}
          <ChevronDown className="disclosure-chevron" size={16} aria-hidden="true" />
        </button>
      </h3>
      <Collapse id={panel} open={open}>
        {children}
      </Collapse>
    </section>
  );
}
