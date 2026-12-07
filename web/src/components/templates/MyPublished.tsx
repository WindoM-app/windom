import { useEffect, useState } from 'react';
import { deleteMine, listMine, type MyTemplate } from '../../lib/community-templates';
import { useSettings } from '../../contexts/SettingsContext';
import { useConfirm } from '../settings/ConfirmDialog';
import { rectsPreview } from './preview-model';
import type { Status } from './status';
import { TemplatePreview } from './TemplatePreview';

const STATE_NOTE: Record<MyTemplate['status'], string> = {
  visible: '',
  hidden: 'Hidden after reports, under review',
  removed: 'Removed by moderation',
};

/** The signed-in person's published templates, each with a Delete. */
export function MyPublished({ onStatus }: { onStatus: (s: Status) => void }) {
  const [items, setItems] = useState<MyTemplate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { ask, dialog } = useConfirm();
  const { settings } = useSettings();

  useEffect(() => {
    let live = true;
    listMine()
      .then((page) => live && setItems(page.items))
      .catch((err: unknown) => live && setError(err instanceof Error ? err.message : 'Could not load your templates.'));
    return () => {
      live = false;
    };
  }, []);

  async function remove(t: MyTemplate) {
    const ok = await ask({
      title: `Delete ${t.name}?`,
      confirmLabel: 'Delete',
      danger: true,
      body: <p>It disappears from the community gallery and its likes are lost. This cannot be undone.</p>,
    });
    if (!ok) return;
    try {
      await deleteMine(t.id);
      setItems((list) => list?.filter((x) => x.id !== t.id) ?? null);
      onStatus({ text: `Deleted ${t.name}` });
    } catch (err) {
      onStatus({ text: err instanceof Error ? err.message : 'Could not delete it.', error: true });
    }
  }

  return (
    <div className="tpl-published">
      {dialog}
      <h3>Your published templates</h3>
      {error ? (
        <p className="tpl-note" role="alert">
          {error}
        </p>
      ) : items === null ? (
        <p className="tpl-note">Loading…</p>
      ) : items.length === 0 ? (
        <p className="tpl-note">You have not published anything yet.</p>
      ) : (
        <ul className="tpl-grid">
          {items.map((t) => (
            <li key={t.id} className="tpl-card">
              <TemplatePreview model={rectsPreview(t.preview, settings)} label={`Layout of ${t.name}`} />
              <div className="tpl-card-text">
                <span className="tpl-card-name" dir="auto">
                  {t.name}
                </span>
                <span className="tpl-card-sub">
                  {STATE_NOTE[t.status] ? (
                    <span className="tpl-warn-text">{STATE_NOTE[t.status]}</span>
                  ) : (
                    `${t.likes} likes`
                  )}
                </span>
              </div>
              <div className="tpl-card-actions">
                <button
                  type="button"
                  className="tpl-btn tpl-btn-danger"
                  onClick={() => void remove(t)}
                  aria-label={`Delete ${t.name}`}
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
