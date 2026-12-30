import { useEffect, useId, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { useSettings } from '../../../contexts/SettingsContext';
import { useLinks, type LinkSave } from '../../../hooks/useLinks';
import { MAX_LINKS, exportLinks, parseImport, resolveLink, sameAddress } from '../../../lib/quick-links';
import { LINK_NAME_MAX, LINK_URL_MAX } from '../../../utils/url';
import { DockIcon } from '../../links/DockItem';
import type { QuickLink } from '../../../types/settings';

const UNDO_MS = 8000;

interface RowProps {
  /** The saved link; null for the draft row that is not saved yet. */
  link: QuickLink | null;
  index: number;
  count: number;
  siteIcons: boolean;
  /** The name of an earlier link with the same address, if any. */
  duplicateOf: string | null;
  autoFocus?: boolean;
  /** Saves; resolves to a message when it could not. */
  onCommit: (link: Pick<QuickLink, 'name' | 'url' | 'icon'>) => Promise<string | null>;
  onMove: (to: number) => void;
  onRemove: () => void;
}

/**
 * One link. What is typed is a draft: it is saved only when valid, on Enter or
 * when focus leaves the row, so a half-typed address never reaches the dock.
 */
function LinkRow({ link, index, count, siteIcons, duplicateOf, autoFocus, onCommit, onMove, onRemove }: RowProps) {
  const [name, setName] = useState(link?.name ?? '');
  const [url, setUrl] = useState(link?.url ?? '');
  const [error, setError] = useState('');
  const [seen, setSeen] = useState(link);
  if (link !== seen) {
    // The saved link changed (saved, moved from another tab): show it.
    setSeen(link);
    setName(link?.name ?? '');
    setUrl(link?.url ?? '');
    setError('');
  }
  const nameRef = useRef<HTMLInputElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const errorId = useId();
  const noteId = useId();

  useEffect(() => {
    if (!autoFocus) return;
    nameRef.current?.focus();
    rowRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [autoFocus]);

  const label = link?.name || 'new link';

  async function commit() {
    if (link && name === link.name && url === link.url) return;
    if (!link && !name.trim() && !url.trim()) return;
    const resolved = resolveLink(name, url);
    if (!resolved.ok) {
      setError(resolved.error);
      return;
    }
    setError((await onCommit(resolved.link)) ?? '');
  }

  const describedBy = [error ? errorId : '', duplicateOf ? noteId : ''].filter(Boolean).join(' ') || undefined;
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void commit();
    } else if (e.key === 'Escape' && link) {
      setName(link.name);
      setUrl(link.url);
      setError('');
    }
  };

  return (
    <div
      ref={rowRef}
      className="link-table-row"
      data-link-id={link?.id ?? 'draft'}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) void commit();
      }}
    >
      <div className="link-favicon-cell">
        <DockIcon link={link ?? { name: name || '?', url, icon: '' }} siteIcons={siteIcons} />
      </div>
      <div className="link-row-fields">
        <input
          ref={nameRef}
          type="text"
          value={name}
          placeholder="Name"
          maxLength={LINK_NAME_MAX}
          dir="auto"
          aria-label={`Name for ${label}`}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={onKey}
          className="link-editor-input glass-input link-text-input"
        />
        <input
          type="text"
          value={url}
          placeholder="example.com or https://…"
          maxLength={LINK_URL_MAX}
          dir="ltr"
          inputMode="url"
          spellCheck={false}
          autoCapitalize="off"
          aria-label={`Address for ${label}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          onChange={(e) => {
            setUrl(e.target.value);
            setError('');
          }}
          onKeyDown={onKey}
          className={`link-editor-input glass-input${error ? ' url-invalid' : ''}`}
        />
        {error && (
          <p id={errorId} role="alert" className="link-row-error">
            {error}
          </p>
        )}
        {duplicateOf && (
          <p id={noteId} className="link-row-note">
            Same address as <bdi>{duplicateOf}</bdi>.
          </p>
        )}
      </div>
      <div className="link-row-actions">
        {link && (
          <>
            <button
              type="button"
              className="link-move-btn"
              data-act="up"
              disabled={index === 0}
              aria-label={`Move ${label} up`}
              onClick={() => onMove(index - 1)}
            >
              <ArrowUp size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="link-move-btn"
              data-act="down"
              disabled={index === count - 1}
              aria-label={`Move ${label} down`}
              onClick={() => onMove(index + 1)}
            >
              <ArrowDown size={14} aria-hidden="true" />
            </button>
          </>
        )}
        <button
          type="button"
          className="link-remove-btn"
          data-act="remove"
          onClick={onRemove}
          aria-label={link ? `Remove ${label}` : 'Discard new link'}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export function LinksSettings() {
  const { settings, update } = useSettings();
  const { links, addLink, addLinks, removeLink, updateLink, moveLink, insertLink } = useLinks();
  const siteIcons = settings.widgets.siteIcons === true;
  const [drafting, setDrafting] = useState(false);
  const [removed, setRemoved] = useState<{ link: QuickLink; index: number } | null>(null);
  const [status, setStatus] = useState('');
  const [problem, setProblem] = useState('');
  const [focusSel, setFocusSel] = useState<string | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const countId = useId();
  const full = links.length >= MAX_LINKS;

  // Put focus where the user's action leaves it (a row's button after a move or removal).
  useEffect(() => {
    if (!focusSel) return;
    const el = focusSel === 'add' ? addRef.current : listRef.current?.querySelector<HTMLElement>(focusSel);
    (el && !(el as HTMLButtonElement).disabled ? el : addRef.current)?.focus();
    setFocusSel(null);
  }, [focusSel, links]);

  useEffect(() => {
    if (!removed) return;
    const timer = setTimeout(() => setRemoved(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [removed]);

  const fail = (r: LinkSave | undefined): boolean => {
    if (r && !r.ok) {
      setProblem(r.message);
      return true;
    }
    setProblem('');
    return false;
  };

  async function remove(index: number) {
    const link = links[index]!;
    if (fail(await removeLink(index))) return;
    setRemoved({ link, index });
    setStatus(`${link.name} removed. Undo is available for a few seconds.`);
    // The next row's remove button, else the previous one, else Add.
    const near = links[index + 1] ?? links[index - 1];
    setFocusSel(near ? `[data-link-id="${near.id}"] [data-act="remove"]` : 'add');
  }

  async function undo() {
    if (!removed) return;
    const { link, index } = removed;
    if (fail(await insertLink(index, link))) return;
    setRemoved(null);
    setStatus(`${link.name} restored`);
    setFocusSel(`[data-link-id="${link.id}"] input`);
  }

  async function move(index: number, to: number, dir: 'up' | 'down') {
    const link = links[index]!;
    if (fail(await moveLink(index, to))) return;
    setStatus(`${link.name}, position ${to + 1} of ${links.length}`);
    const atEnd = dir === 'up' ? to === 0 : to === links.length - 1;
    setFocusSel(`[data-link-id="${link.id}"] [data-act="${atEnd ? (dir === 'up' ? 'down' : 'up') : dir}"]`);
  }

  async function onImportFile(file: File | undefined) {
    if (!file) return;
    const result = parseImport(await file.text(), links);
    if (!result.ok) {
      setStatus(result.error);
      return;
    }
    if (result.add.length && fail(await addLinks(result.add))) return;
    const skipped = [
      result.duplicates && `${result.duplicates} already there`,
      result.invalid && `${result.invalid} not valid`,
      result.truncated && `${result.truncated} over the ${MAX_LINKS} link limit`,
    ].filter(Boolean);
    setStatus(
      `Imported ${result.add.length} ${result.add.length === 1 ? 'link' : 'links'}${skipped.length ? ` (skipped: ${skipped.join(', ')})` : ''}.`,
    );
  }

  function exportFile() {
    const url = URL.createObjectURL(new Blob([exportLinks(links)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'windom-quick-links.json';
    a.click();
    URL.revokeObjectURL(url);
    setStatus(`Exported ${links.length} links`);
  }

  return (
    <div className="links-settings">
      <p className="settings-hint link-intro">
        Quick links sit in the dock at the top of your new tab. Add a site by its name and address; drag the order there
        or use the arrows here.
      </p>

      <div className="link-table-header">
        <span>Links</span>
        <span id={countId}>
          {links.length} of {MAX_LINKS} links used
        </span>
      </div>

      <div ref={listRef} className="link-editor-list link-editor-table">
        {links.length === 0 && !drafting && (
          <p className="link-empty">
            No links yet. Links you add appear in the dock on your new tab, and each one opens its site in the same tab.
          </p>
        )}
        {links.map((link, i) => {
          const dup = links.slice(0, i).find((other) => sameAddress(other.url, link.url));
          return (
            <LinkRow
              key={link.id}
              link={link}
              index={i}
              count={links.length}
              siteIcons={siteIcons}
              duplicateOf={dup ? dup.name : null}
              onCommit={async (next) => {
                const r = await updateLink(i, { ...link, ...next });
                return r && !r.ok ? r.message : null;
              }}
              onMove={(to) => void move(i, to, to < i ? 'up' : 'down')}
              onRemove={() => void remove(i)}
            />
          );
        })}
        {drafting && (
          <LinkRow
            key="draft"
            link={null}
            index={links.length}
            count={links.length + 1}
            siteIcons={false}
            duplicateOf={null}
            autoFocus
            onCommit={async (next) => {
              const r = await addLink(next);
              if (r && !r.ok) return r.message;
              setDrafting(false);
              setStatus(`${next.name} added`);
              return null;
            }}
            onMove={() => undefined}
            onRemove={() => {
              setDrafting(false);
              setFocusSel('add');
            }}
          />
        )}
      </div>

      {removed && (
        <p className="link-undo">
          <bdi>{removed.link.name}</bdi> removed.{' '}
          <button type="button" className="link-undo-btn" onClick={() => void undo()}>
            Undo
          </button>
        </p>
      )}
      {problem && (
        <p role="alert" className="link-row-error">
          {problem}
        </p>
      )}

      <button
        ref={addRef}
        type="button"
        onClick={() => setDrafting(true)}
        disabled={full || drafting}
        aria-describedby={countId}
        className="link-add-btn"
      >
        + Add Link
      </button>
      {full && <p className="link-row-note">{`${MAX_LINKS} of ${MAX_LINKS} links used`}. Remove one to add another.</p>}

      <div className="settings-group link-share">
        <span className="settings-label">Share or back up</span>
        <div className="link-share-buttons">
          <button type="button" className="link-secondary-btn" onClick={exportFile} disabled={links.length === 0}>
            Export links
          </button>
          <button type="button" className="link-secondary-btn" onClick={() => fileRef.current?.click()}>
            Import links
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            tabIndex={-1}
            aria-label="Choose a quick-links file to import"
            onChange={(e) => {
              void onImportFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      <div className="settings-group">
        <span className="settings-label">Icons</span>
        <label className="visibility-row" style={{ cursor: 'pointer' }}>
          <span className="visibility-row-label">Get icons from Google (sends hostnames to Google)</span>
          <span className="toggle-switch">
            <input
              type="checkbox"
              checked={siteIcons}
              onChange={(e) => void update('widgets', { siteIcons: e.target.checked })}
            />
            <span className="toggle-track">
              <span className="toggle-knob" />
            </span>
          </span>
        </label>
        <span className="settings-hint">
          Off: each link shows the icon your browser has saved for it, or its first letter until you have visited it;
          nothing leaves this device. On: the dock asks Google for each site&apos;s icon, which tells Google which sites
          you link to.
        </span>
      </div>

      <p className="sr-only" role="status">
        {status}
      </p>
    </div>
  );
}
