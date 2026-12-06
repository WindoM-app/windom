import { useEffect, useState } from 'react';
import { deleteMine, listMine, type MyTemplate } from '../../../lib/community-templates';
import { useConfirm } from '../ConfirmDialog';
import { LayoutPreview } from './LayoutPreview';
import type { Status } from './template-status';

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
    <div className="my-published">
      {dialog}
      <h4 className="community-subheading">Your published templates</h4>
      {error ? (
        <p className="settings-hint" role="alert">
          {error}
        </p>
      ) : items === null ? (
        <p className="settings-hint">Loading…</p>
      ) : items.length === 0 ? (
        <p className="settings-hint">You have not published anything yet.</p>
      ) : (
        <div className="templates-grid">
          {items.map((t) => (
            <div key={t.id} className="template-card">
              <LayoutPreview layout={t.preview} />
              <div className="template-info">
                <span className="template-name" dir="auto">
                  {t.name}
                </span>
                <span className="community-meta">{t.likes} likes</span>
                {STATE_NOTE[t.status] && <span className="community-newer">{STATE_NOTE[t.status]}</span>}
              </div>
              <div className="template-actions">
                <button
                  type="button"
                  className="template-delete-btn template-delete-danger"
                  onClick={() => void remove(t)}
                  aria-label={`Delete ${t.name}`}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
