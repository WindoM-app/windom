import { useState } from 'react';
import { useSettings, useSettingsSection } from '../../../contexts/SettingsContext';
import {
  WIDGETS,
  sanitizeLayout,
  BIG_COLS,
  STORED_ROWS,
  type GridItem,
  type WidgetId,
} from '../../../lib/dashboard-grid';
import { migrateTemplate } from '../../../lib/grid-engine/migrate';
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
          <button type="button" className="template-delete-btn" onClick={onDelete} aria-label={`Delete ${name}`}>
            Delete
          </button>
        )}
      </div>
    </div>
  );
}

export function TemplatesGallery() {
  const { settings, update, updateMultiple } = useSettings();
  const layout = useSettingsSection('layout');
  const saved = useSettingsSection('templates').saved ?? [];
  const [name, setName] = useState('');
  const [status, setStatus] = useState('');

  function apply(template: Pick<SettingsTemplate, 'id' | 'name' | 'settings' | 'layout' | 'pinned'>) {
    if (
      !confirm(
        `Apply "${template.name}"? Your widgets move to its places and it sets which widgets show and how the clock looks. Links, keys and accounts stay.`,
      )
    )
      return;
    void updateMultiple(applyTemplate(template, layout));
    setStatus(`Applied ${template.name}`);
  }

  function save(event: React.SubmitEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || saved.length >= MAX_SAVED_TEMPLATES) return;
    const id = `mine-${Date.now().toString(36)}`;
    const next = [...saved, captureTemplate(settings, trimmed, id)];
    if (!templatesFit(next)) {
      setStatus('This layout is too large to save with your other templates. Delete one first.');
      return;
    }
    void update('templates', { saved: next });
    void update('layout', { template: id });
    setName('');
    setStatus(`Saved ${trimmed}`);
  }

  function remove(id: string, label: string) {
    if (!confirm(`Delete "${label}"? Your new tab stays as it is.`)) return;
    void update('templates', { saved: saved.filter((t) => t.id !== id) });
    setStatus(`Deleted ${label}`);
  }

  const full = saved.length >= MAX_SAVED_TEMPLATES;

  return (
    <div className="templates-gallery">
      <h3 className="settings-section-heading">Your templates</h3>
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
        <div className="templates-grid">
          {saved.map(migrateTemplate).map((t) => (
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
      <p className="sr-only" role="status">
        {status}
      </p>
    </div>
  );
}
