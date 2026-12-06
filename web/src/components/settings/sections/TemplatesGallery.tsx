import { useEffect, useRef, useState } from 'react';
import { useSettings, useSettingsSection } from '../../../contexts/SettingsContext';
import type { Settings } from '../../../types/settings';
import {
  WIDGETS,
  sanitizeLayout,
  BIG_COLS,
  STORED_ROWS,
  type GridItem,
  type WidgetId,
} from '../../../lib/dashboard-grid';
import { isNewerVersion, migrateTemplate } from '../../../lib/grid-engine/migrate';
import {
  MAX_SAVED_TEMPLATES,
  TEMPLATES,
  applyTemplate,
  captureTemplate,
  shownInTemplate,
  templatesFit,
  type SettingsTemplate,
} from '../../../lib/templates';

/** A small picture of the grid: one block per widget the template shows, where it sits. */
function LayoutPreview({ layout, shown }: { layout: GridItem[]; shown: Set<WidgetId> }) {
  const items = sanitizeLayout(layout, BIG_COLS, STORED_ROWS, false, [...shown]).filter((g) => shown.has(g.i));
  return (
    <div
      className="template-preview"
      aria-hidden="true"
      style={{ '--preview-cols': BIG_COLS, '--preview-rows': STORED_ROWS } as React.CSSProperties}
    >
      {items.map((g) => (
        <span
          key={g.i}
          className={`template-preview-block template-preview-${g.i}`}
          style={{ gridColumn: `${g.x + 1} / span ${g.w}`, gridRow: `${g.y + 1} / span ${g.h}` }}
          title={WIDGETS[g.i].label}
        />
      ))}
    </div>
  );
}

interface CardProps {
  name: string;
  description?: string;
  accent?: string;
  layout: GridItem[];
  shown: Set<WidgetId>;
  active: boolean;
  onApply: () => void;
  onDelete?: () => void;
}

function TemplateCard({ name, description, accent, layout, shown, active, onApply, onDelete }: CardProps) {
  return (
    <div className="template-card" style={{ '--template-accent': accent ?? '#ffffff' } as React.CSSProperties}>
      <LayoutPreview layout={layout} shown={shown} />
      <div className="template-info">
        <span className="template-name">
          {name}
          {active && <span className="template-current"> · in use</span>}
        </span>
        {description && <span className="template-desc">{description}</span>}
      </div>
      <div className="template-actions">
        <button type="button" className="template-apply-btn" onClick={onApply} aria-label={`Apply ${name}`}>
          Apply
        </button>
        {onDelete && (
          <button
            type="button"
            className="template-delete-btn template-delete-danger"
            onClick={onDelete}
            aria-label={`Delete ${name}`}
          >
            Delete
          </button>
        )}
      </div>
    </div>
  );
}

const STATUS_MS = 6000;

interface Status {
  text: string;
  error?: boolean;
  undo?: () => void;
}

/** "Work" taken: "Work 2", "Work 3"... so two cards never share a name. */
function uniqueName(wanted: string, taken: readonly string[]): string {
  const lower = new Set(taken.map((t) => t.toLowerCase()));
  if (!lower.has(wanted.toLowerCase())) return wanted;
  for (let n = 2; ; n++) {
    const candidate = `${wanted.slice(0, 40 - String(n).length - 1)} ${n}`;
    if (!lower.has(candidate.toLowerCase())) return candidate;
  }
}

export function TemplatesGallery() {
  const { settings, update, updateMultiple } = useSettings();
  const layout = useSettingsSection('layout');
  const saved = useSettingsSection('templates').saved ?? [];
  const [name, setName] = useState('');
  const [status, setStatus] = useState<Status | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const savedGrid = useRef<HTMLDivElement>(null);
  const scrollToNew = useRef(false);

  const say = (next: Status) => {
    setStatus(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setStatus(null), STATUS_MS);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  // A new card lands at the end of a long page: bring it into view.
  useEffect(() => {
    if (!scrollToNew.current) return;
    scrollToNew.current = false;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    savedGrid.current?.lastElementChild?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
  }, [saved.length]);

  // Applying changes the page but takes nothing away, so it happens at once and can be undone.
  function apply(template: Pick<SettingsTemplate, 'id' | 'name' | 'settings' | 'layout' | 'pinned' | 'off'>) {
    const patch = applyTemplate(template, layout);
    const before = Object.fromEntries(
      (Object.keys(patch) as (keyof Settings)[]).map((key) => [key, settings[key]]),
    ) as Partial<Settings>;
    void updateMultiple(patch);
    say({ text: `Applied ${template.name}`, undo: () => void updateMultiple(before) });
  }

  function save(event: React.SubmitEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || saved.length >= MAX_SAVED_TEMPLATES) return;
    const id = `mine-${crypto.randomUUID().slice(0, 8)}`;
    const unique = uniqueName(trimmed, [...saved.map((t) => t.name), ...TEMPLATES.map((t) => t.name)]);
    const next = [...saved, captureTemplate(settings, unique, id)];
    if (!templatesFit(next)) {
      say({ text: 'This layout is too large to save with your other templates. Delete one first.', error: true });
      return;
    }
    scrollToNew.current = true;
    void update('templates', { saved: next });
    void update('layout', { template: id });
    setName('');
    say({ text: `Saved ${unique} (${next.length} of ${MAX_SAVED_TEMPLATES})` });
  }

  function remove(id: string, label: string) {
    const before = saved;
    void update('templates', { saved: saved.filter((t) => t.id !== id) });
    say({ text: `Deleted ${label}`, undo: () => void update('templates', { saved: before }) });
  }

  const full = saved.length >= MAX_SAVED_TEMPLATES;

  return (
    <div className="templates-gallery">
      <div className="template-status-region" role="status" aria-live="polite">
        {status && (
          <div className={`template-status${status.error ? ' error' : ''}`}>
            <span>{status.text}</span>
            {status.undo && (
              <button
                type="button"
                className="template-status-undo"
                onClick={() => {
                  status.undo?.();
                  say({ text: 'Undone' });
                }}
              >
                Undo
              </button>
            )}
          </div>
        )}
      </div>
      <section className="settings-group">
        <h3 className="settings-section-heading">
          Your templates{' '}
          <span className="template-count">
            {saved.length} of {MAX_SAVED_TEMPLATES} saved
          </span>
        </h3>
        <form className="settings-row-with-btn template-save" onSubmit={save}>
          <input
            className="settings-input"
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name this layout"
            aria-label="Template name"
            disabled={full}
          />
          <button type="submit" className="settings-save-btn template-save-btn" disabled={full || !name.trim()}>
            Save current
          </button>
        </form>
        <p className="settings-hint">
          {full
            ? `You have ${MAX_SAVED_TEMPLATES}, the most there is room for. Delete one to save another.`
            : 'Saves where your widgets are, which show, and how the clock looks. It syncs with your settings.'}
        </p>
        {saved.length > 0 && (
          <div className="templates-grid" ref={savedGrid}>
            {saved
              .filter((t) => !isNewerVersion(t.v))
              .map(migrateTemplate)
              .map((t) => (
                <TemplateCard
                  key={t.id}
                  name={t.name}
                  layout={t.items}
                  shown={shownInTemplate(t.settings, t.pinned)}
                  active={layout.template === t.id}
                  onApply={() => apply({ ...t, layout: t.items })}
                  onDelete={() => remove(t.id, t.name)}
                />
              ))}
          </div>
        )}
      </section>

      <section className="settings-group">
        <h3 className="settings-section-heading">Built in</h3>
        <div className="templates-grid">
          {TEMPLATES.map((t) => (
            <TemplateCard
              key={t.id}
              name={t.name}
              description={t.description}
              accent={t.accent}
              layout={t.layout}
              shown={shownInTemplate(t.settings, t.pinned)}
              active={layout.template === t.id}
              onApply={() => apply(t)}
            />
          ))}
        </div>
      </section>
    </div>
  );
}
