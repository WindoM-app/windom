import { useRef, useState } from 'react';
import { useSettings, useSettingsSection } from '../../contexts/SettingsContext';
import { turnsOff } from '../../lib/community-templates';
import type { SavedTemplate } from '../../lib/dashboard-grid';
import { isNewerVersion, migrateTemplate } from '../../lib/grid-engine/migrate';
import { MAX_SAVED_TEMPLATES, TEMPLATES, captureTemplate, templatesFit, uniqueName } from '../../lib/templates';
import { DetailPane, TemplateCard, WidgetLists, useDetail } from './parts';
import { templatePreview } from './preview-model';
import { useApplyTemplate, type Status } from './status';

const TOO_LARGE = 'This layout is too large to save. Remove some styled tiles and try again.';

/** The names a new or renamed template must differ from. */
const takenNames = (others: SavedTemplate[]) => [...others.map((t) => t.name), ...TEMPLATES.map((t) => t.name)];

function RenameForm({ name, onDone }: { name: string; onDone: (next: string | null) => void }) {
  const [value, setValue] = useState(name);
  return (
    <form
      className="tpl-rename"
      onSubmit={(e) => {
        e.preventDefault();
        onDone(value.trim() || null);
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        onDone(null);
      }}
    >
      <input
        className="settings-input"
        value={value}
        maxLength={40}
        autoFocus
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setValue(e.target.value)}
        aria-label={`New name for ${name}`}
        dir="auto"
      />
      <button type="submit" className="tpl-btn tpl-btn-primary">
        OK
      </button>
    </form>
  );
}

export function MineView({ say }: { say: (s: Status) => void }) {
  const { settings, update } = useSettings();
  const layout = useSettingsSection('layout');
  const saved = useSettingsSection('templates').saved ?? [];
  const apply = useApplyTemplate(say);
  const detail = useDetail();
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const nameBox = useRef<HTMLInputElement>(null);
  const full = saved.length >= MAX_SAVED_TEMPLATES;

  const entries = saved
    .filter((t) => !isNewerVersion(t.v))
    .map(migrateTemplate)
    .map((t) => ({ t, model: templatePreview(t, settings) }));
  const open = entries.find((e) => e.t.id === detail.openId);

  function save(event: React.SubmitEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || full) return;
    const id = `mine-${crypto.randomUUID().slice(0, 8)}`;
    const unique = uniqueName(trimmed, takenNames(saved));
    const next = [...saved, captureTemplate(settings, unique, id)];
    if (!templatesFit(next)) {
      say({ text: TOO_LARGE, error: true });
      return;
    }
    void update('templates', { saved: next });
    void update('layout', { template: id });
    setName('');
    say({ text: `Saved ${unique} (${next.length} of ${MAX_SAVED_TEMPLATES})` });
  }

  function remove(id: string, label: string) {
    const before = saved;
    void update('templates', { saved: saved.filter((t) => t.id !== id) });
    detail.close();
    nameBox.current?.focus();
    say({ text: `Deleted ${label}`, undo: () => void update('templates', { saved: before }) });
  }

  function rename(id: string, wanted: string | null) {
    setRenaming(null);
    const current = saved.find((t) => t.id === id);
    if (!current || !wanted || wanted === current.name) return;
    const unique = uniqueName(wanted, takenNames(saved.filter((t) => t.id !== id)));
    const next = saved.map((t) => (t.id === id ? { ...t, name: unique } : t));
    if (!templatesFit(next)) {
      say({ text: TOO_LARGE, error: true });
      return;
    }
    void update('templates', { saved: next });
    say({ text: `Renamed to ${unique}`, undo: () => void update('templates', { saved }) });
  }

  const applyButton = (t: SavedTemplate) => (
    <button
      type="button"
      className="tpl-btn tpl-btn-primary"
      onClick={() => apply({ ...t, layout: t.items })}
      aria-label={`Apply ${t.name}`}
    >
      Apply
    </button>
  );
  const deleteButton = (t: SavedTemplate) => (
    <button
      type="button"
      className="tpl-btn tpl-btn-danger"
      onClick={() => remove(t.id, t.name)}
      aria-label={`Delete ${t.name}`}
    >
      Delete
    </button>
  );

  return (
    <>
      <div className="library-window-results" hidden={!!open}>
        <form className="tpl-toolbar" onSubmit={save}>
          <input
            ref={nameBox}
            className="settings-input"
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name this layout"
            aria-label="Template name"
            disabled={full}
            dir="auto"
          />
          <button type="submit" className="tpl-btn tpl-btn-primary" disabled={full || !name.trim()}>
            Save current
          </button>
          <span className="tpl-count">
            {saved.length} of {MAX_SAVED_TEMPLATES} saved
          </span>
        </form>
        {full && (
          <p className="tpl-note">
            {saved.length > MAX_SAVED_TEMPLATES
              ? `You have ${saved.length}: this device's and your account's together, all kept. To save new ones, delete down to fewer than ${MAX_SAVED_TEMPLATES}.`
              : `You have ${MAX_SAVED_TEMPLATES}, the most you can save. Delete one to save another.`}
          </p>
        )}
        {entries.length === 0 ? (
          <p className="library-window-empty">
            Nothing saved yet. Name your current layout above and it is kept here, synced with your settings.
          </p>
        ) : (
          <ul className="tpl-grid" aria-label="My templates">
            {entries.map(({ t, model }) => (
              <TemplateCard
                key={t.id}
                name={t.name}
                model={model}
                inUse={layout.template === t.id}
                onOpen={(from) => detail.open(t.id, from)}
                edit={
                  renaming === t.id ? <RenameForm name={t.name} onDone={(next) => rename(t.id, next)} /> : undefined
                }
                sub={`${model.tiles.length} ${model.tiles.length === 1 ? 'widget' : 'widgets'}`}
              >
                {applyButton(t)}
                <button
                  type="button"
                  className="tpl-btn"
                  onClick={() => setRenaming(t.id)}
                  aria-label={`Rename ${t.name}`}
                >
                  Rename
                </button>
                {deleteButton(t)}
              </TemplateCard>
            ))}
          </ul>
        )}
      </div>
      {open && (
        <DetailPane
          name={open.t.name}
          model={open.model}
          onBack={detail.close}
          actions={
            <>
              {applyButton(open.t)}
              {deleteButton(open.t)}
            </>
          }
        >
          <WidgetLists model={open.model} off={turnsOff(open.t)} />
        </DetailPane>
      )}
    </>
  );
}
