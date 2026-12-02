import { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { isValidUrl } from '../../utils/url';
import type { QuickLink } from '../../types/settings';

/** What the dock's form is doing: adding, editing the link at an index, or closed. */
export type DockFormMode = 'add' | number | null;

interface Props {
  mode: DockFormMode;
  /** The link being edited (its fields prefill the form). */
  initial?: QuickLink;
  onSubmit: (link: Pick<QuickLink, 'name' | 'url' | 'icon'>) => void;
  /** `escape`: closed from the keyboard, so the caller puts focus back where it came from. */
  onClose: (how: 'escape' | 'other') => void;
}

/** A typed address becomes a URL: a bare `example.com` gets https://, a scheme is kept. */
function toDestination(typed: string): string {
  return /^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`;
}

/**
 * The dock's add/edit form. It stays mounted (closed, it is inert) so its open
 * and close can animate; each change of `mode` starts the fields again from
 * `initial` (empty when adding or closed).
 */
export function DockLinkForm({ mode, initial, onSubmit, onClose }: Props) {
  const [name, setName] = useState(initial?.name ?? '');
  const [url, setUrl] = useState(initial?.url ?? '');
  const [urlError, setUrlError] = useState('');
  const [seenMode, setSeenMode] = useState(mode);
  if (mode !== seenMode) {
    // Reset during render (not in an effect), so the new fields show in the same frame.
    setSeenMode(mode);
    setName(initial?.name ?? '');
    setUrl(initial?.url ?? '');
    setUrlError('');
  }
  const formRef = useRef<HTMLFormElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const nameId = useId();
  const urlId = useId();
  const urlErrorId = useId();
  const open = mode !== null;
  const editing = typeof mode === 'number';

  // Focus the first field once the panel has started to open.
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => nameInputRef.current?.focus(), 50);
    return () => clearTimeout(timer);
  }, [open]);

  // A click anywhere else closes it - added after the click that opened it has finished bubbling.
  useEffect(() => {
    if (!open) return;
    function handleClick(e: MouseEvent) {
      if (formRef.current && !formRef.current.contains(e.target as Node)) onClose('other');
    }
    const timer = setTimeout(() => document.addEventListener('click', handleClick));
    return () => {
      clearTimeout(timer);
      document.removeEventListener('click', handleClick);
    };
  }, [open, onClose]);

  const handleSubmit = (e: React.SubmitEvent) => {
    e.preventDefault();
    const typed = url.trim();
    if (!typed) return;
    const destination = toDestination(typed);
    if (!isValidUrl(destination)) {
      setUrlError('Enter a valid HTTP or HTTPS URL.');
      return;
    }
    onSubmit({
      name: name.trim() || new URL(destination).hostname.replace(/^www\./, ''),
      url: destination,
      icon: '',
    });
  };

  return (
    <form
      ref={formRef}
      className={`dock-form-panel glass-panel${open ? ' open' : ''}`}
      inert={!open}
      aria-label={editing ? 'Edit link' : 'Add a link'}
      onClick={(e) => e.stopPropagation()}
      onSubmit={handleSubmit}
      onKeyDown={(e) => {
        if (open && e.key === 'Escape') {
          e.stopPropagation();
          onClose('escape');
        }
      }}
    >
      <button
        type="button"
        className="dock-form-close"
        onClick={() => onClose('other')}
        aria-label={editing ? 'Cancel editing the link' : 'Cancel adding a link'}
      >
        <X size={16} />
      </button>
      <label htmlFor={nameId} className="sr-only">
        Link name
      </label>
      <input
        ref={nameInputRef}
        id={nameId}
        className="dock-form-input glass-input"
        type="text"
        placeholder="Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <label htmlFor={urlId} className="sr-only">
        Link URL
      </label>
      <input
        id={urlId}
        className="dock-form-input glass-input"
        type="text"
        inputMode="url"
        spellCheck={false}
        autoCapitalize="off"
        placeholder="https://..."
        aria-invalid={!!urlError}
        aria-describedby={urlError ? urlErrorId : undefined}
        value={url}
        onChange={(e) => {
          setUrl(e.target.value);
          setUrlError('');
        }}
      />
      {urlError && (
        <p id={urlErrorId} role="alert" className="auth-field-error">
          {urlError}
        </p>
      )}
      <button type="submit" className="dock-form-submit">
        {editing ? 'Save' : 'Add'}
      </button>
    </form>
  );
}
