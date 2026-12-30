import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { ArrowLeft } from 'lucide-react';
import { TemplatePreview } from './TemplatePreview';
import { shownLabels, type PreviewModel } from './preview-model';

/** Which template is open large, and the way back: focus returns to the card it came from. */
export function useDetail() {
  const [openId, setOpenId] = useState<string | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (!openId && wasOpen.current && opener.current?.isConnected) opener.current.focus();
    wasOpen.current = openId !== null;
  }, [openId]);
  return {
    openId,
    open: (id: string, from: HTMLElement | null = null) => {
      opener.current = from;
      setOpenId(id);
    },
    close: () => setOpenId(null),
  };
}

interface CardProps {
  name: string;
  model: PreviewModel;
  inUse?: boolean;
  ref?: Ref<HTMLLIElement>;
  onOpen: (from: HTMLElement) => void;
  /** The line under the name: a description or the author. */
  sub?: ReactNode;
  /** Replaces the name and its line (the rename box). */
  edit?: ReactNode;
  children?: ReactNode;
}

/** One template in a grid: a fixed size, a large picture that opens it, and its actions. */
export function TemplateCard({ name, model, inUse, ref, onOpen, sub, edit, children }: CardProps) {
  return (
    <li className="tpl-card" ref={ref}>
      <button
        type="button"
        className="tpl-card-open"
        aria-label={`Preview ${name}`}
        onClick={(e) => onOpen(e.currentTarget)}
      >
        <TemplatePreview model={model} label={`Layout of ${name}`} />
      </button>
      {inUse && <span className="tpl-badge">In use</span>}
      {edit ?? (
        <div className="tpl-card-text">
          <span className="tpl-card-name" dir="auto" title={name}>
            {name}
          </span>
          <span className="tpl-card-sub" dir="auto">
            {sub}
          </span>
        </div>
      )}
      <div className="tpl-card-actions">{children}</div>
    </li>
  );
}

/** "Shows" and "Turns off", in words. */
export function WidgetLists({ model, off }: { model: PreviewModel; off?: string[] }) {
  return (
    <dl className="tpl-lists">
      <dt>Shows</dt>
      <dd>{shownLabels(model).join(', ') || 'Nothing'}</dd>
      {off && off.length > 0 && (
        <>
          <dt>Turns off</dt>
          <dd>{off.join(', ')}</dd>
        </>
      )}
    </dl>
  );
}

interface DetailProps {
  name: string;
  model: PreviewModel;
  onBack: () => void;
  actions: ReactNode;
  children?: ReactNode;
}

/** One template, large, before it is applied. Escape goes back to the grid, not out of the window. */
export function DetailPane({ name, model, onBack, actions, children }: DetailProps) {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus(), []);
  return (
    <div
      className="library-window-results tpl-detail"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        onBack();
      }}
    >
      <button type="button" ref={back} className="tpl-btn tpl-back" onClick={onBack}>
        <ArrowLeft size={14} aria-hidden="true" />
        Back
      </button>
      <TemplatePreview model={model} label={`Preview of ${name}`} />
      <div className="tpl-detail-bar">
        <h3 dir="auto">{name}</h3>
        <div className="tpl-detail-actions">{actions}</div>
      </div>
      {children}
    </div>
  );
}
