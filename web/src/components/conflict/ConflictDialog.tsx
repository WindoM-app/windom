/**
 * Two layouts side by side, each drawn as the page would look, and the choice between them.
 * Closing (or Escape) decides nothing.
 */
import { useState } from 'react';
import { GitCompareArrows } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSettings } from '../../contexts/SettingsContext';
import { useSpotifyAccess } from '../../hooks/useSpotifyAccess';
import { useSpotifyEmbedItem } from '../../hooks/useSpotifyEmbed';
import { clearConflict, type Conflict } from '../../lib/conflicts';
import { GRID } from '../../lib/grid-engine/spec';
import { LOOK_SECTIONS, lookDifferences, lookOf, withLook, type Difference } from '../../lib/look';
import { pickSections } from '../../lib/settings-store';
import { MAX_SAVED_TEMPLATES, TEMPLATES, captureTemplate, templatesFit, uniqueName } from '../../lib/templates';
import type { Settings } from '../../types/settings';
import { pagePreview } from '../templates/preview-model';
import { TemplatePreview } from '../templates/TemplatePreview';
import { LibraryWindow, useLibraryWindow } from '../ui/LibraryWindow';
import { useWallpaper } from './useWallpaper';

interface Side {
  /** `live` is what this page has stored now; `other` is the copy waiting beside it. */
  id: 'live' | 'other';
  title: string;
  /** The name it takes if it is saved as a template. */
  saveAs: string;
  settings: Settings;
  at?: number;
}

function sidesOf(conflict: Conflict, settings: Settings): [Side, Side] {
  const live = { id: 'live' as const, settings, at: conflict.liveAt };
  const other = { id: 'other' as const, settings: withLook(settings, conflict.other), at: conflict.otherAt };
  return conflict.kind === 'account'
    ? [
        { ...live, title: 'This device', saveAs: 'This device' },
        { ...other, title: 'Your account', saveAs: 'From your account' },
      ]
    : [
        { ...other, title: 'This tab (not saved)', saveAs: 'Unsaved edit' },
        { ...live, title: 'Other tab', saveAs: 'Other tab' },
      ];
}

const when = (at: number | undefined) =>
  at ? `Changed ${new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(at)}` : '';

function SidePane({
  side,
  narrow,
  userId,
  onKeep,
}: {
  side: Side;
  narrow: boolean;
  userId: string | undefined;
  onKeep: () => void;
}) {
  const { source } = useSpotifyAccess();
  const { item } = useSpotifyEmbedItem();
  const wallpaper = useWallpaper(side.settings.background.source, userId);
  const model = pagePreview(side.settings, { narrow, spotifySource: source, hasEmbedItem: item !== null });
  return (
    <section className="conflict-side" data-side={side.id} aria-label={side.title}>
      {/* One rule rather than a style attribute: an uploaded wallpaper is a very long data URL. */}
      {wallpaper && (
        <style>{`.conflict-window [data-side='${side.id}'] .tpl-preview { background-image: ${wallpaper}; }`}</style>
      )}
      <div className="conflict-side-head">
        <h3>{side.title}</h3>
        <span className="tpl-note">{when(side.at)}</span>
      </div>
      <TemplatePreview model={model} label={`How the new tab would look: ${side.title}`} />
      <button
        type="button"
        className="tpl-btn tpl-btn-primary conflict-keep"
        aria-label={`Keep this one: ${side.title}`}
        onClick={onKeep}
      >
        Keep this one
      </button>
    </section>
  );
}

function Differences({ list, titles }: { list: Difference[]; titles: [string, string] }) {
  return (
    <div className="conflict-diff">
      <h3>What differs</h3>
      <dl className="tpl-lists">
        {list.map((d) => (
          <div key={d.label} className="conflict-diff-row">
            <dt>{d.label}</dt>
            <dd>{d.b === undefined ? d.a : `${titles[0]}: ${d.a} · ${titles[1]}: ${d.b}`}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function ConflictDialog({ conflict, onClose }: { conflict: Conflict; onClose: () => void }) {
  const { settings, update, updateMultiple } = useSettings();
  const { user } = useAuth();
  const win = useLibraryWindow(onClose);
  const sides = sidesOf(conflict, settings);
  const differences = lookDifferences(lookOf(sides[0].settings), lookOf(sides[1].settings));
  const hasNarrow = sides.some((s) => s.settings.layout.small?.length);
  const [narrow, setNarrow] = useState(
    () =>
      hasNarrow &&
      (window.innerWidth < GRID.minWidth ||
        (differences.length === 1 && differences[0]!.label === 'Narrow window arrangement')),
  );
  const [saveOther, setSaveOther] = useState(false);
  const [error, setError] = useState('');
  const saved = settings.templates.saved ?? [];

  async function keep(chosen: Side) {
    const rest = sides.find((s) => s.id !== chosen.id)!;
    let templates = saved;
    if (saveOther) {
      const name = uniqueName(
        rest.saveAs,
        [...saved, ...TEMPLATES].map((t) => t.name),
      );
      const template = captureTemplate(rest.settings, name, `mine-${crypto.randomUUID().slice(0, 8)}`);
      if (!templatesFit([template])) {
        setError('The other layout is too large to save as a template. Untick the box to go on without it.');
        return;
      }
      templates = [...saved, template];
    }
    win.requestClose();
    if (templates !== saved) void update('templates', { saved: templates });
    await clearConflict(conflict.kind);
    // Written even when it is what is stored already: that is what sends it to the account.
    await updateMultiple(pickSections(chosen.settings, LOOK_SECTIONS));
  }

  return (
    <LibraryWindow
      win={win}
      className="templates-window conflict-window"
      title="Which layout do you want?"
      closeLabel="Decide later"
      icon={<GitCompareArrows size={22} aria-hidden="true" />}
    >
      <p className="library-window-hint">
        {conflict.kind === 'account'
          ? 'This device and your account have different layouts. Nothing is overwritten until you choose.'
          : 'Another tab changed the layout while you were arranging it here. Nothing is overwritten until you choose.'}
      </p>
      <div className="library-window-results conflict-body">
        {hasNarrow && (
          <div className="conflict-view" role="group" aria-label="Window size shown">
            {[false, true].map((n) => (
              <button
                key={String(n)}
                type="button"
                className="tpl-chip"
                aria-pressed={narrow === n}
                onClick={() => setNarrow(n)}
              >
                {n ? 'Narrow window' : 'Wide window'}
              </button>
            ))}
          </div>
        )}
        <div className="conflict-sides" data-narrow={narrow || undefined}>
          {sides.map((side) => (
            <SidePane key={side.id} side={side} narrow={narrow} userId={user?.id} onKeep={() => void keep(side)} />
          ))}
        </div>
        <label className="conflict-save">
          <input type="checkbox" checked={saveOther} onChange={(e) => setSaveOther(e.target.checked)} />
          <span>
            Save the one I do not keep as a template
            {saved.length >= MAX_SAVED_TEMPLATES &&
              ` (you already have ${saved.length}; it is kept as one more than usual)`}
          </span>
        </label>
        {error && (
          <p className="tpl-alert" role="alert">
            {error}
          </p>
        )}
        <Differences list={differences} titles={[sides[0].title, sides[1].title]} />
      </div>
    </LibraryWindow>
  );
}
