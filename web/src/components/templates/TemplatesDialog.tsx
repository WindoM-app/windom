import { useRef, useState } from 'react';
import { LayoutTemplate } from 'lucide-react';
import { useSettingsSection } from '../../contexts/SettingsContext';
import { SETTINGS_EVENT } from '../../lib/settings-events';
import { MAX_SAVED_TEMPLATES } from '../../lib/templates';
import { LibraryWindow, useLibraryWindow } from '../ui/LibraryWindow';
import { BuiltInView } from './BuiltInView';
import { CommunityView } from './CommunityView';
import { MineView } from './MineView';
import { PublishView } from './PublishView';
import { StatusRegion, useStatus } from './status';

type TemplatesView = 'builtin' | 'mine' | 'community' | 'publish';

const VIEWS: { id: TemplatesView; label: string; hint: string }[] = [
  { id: 'builtin', label: 'Built-in', hint: 'Pick a picture to see it large. Applying can be undone.' },
  { id: 'mine', label: 'My templates', hint: 'Layouts you saved. They sync with your settings.' },
  { id: 'community', label: 'Community', hint: 'Layouts shared by other people. Browsing needs no account.' },
  { id: 'publish', label: 'Publish', hint: 'Share the layout you have on your new tab right now.' },
];

/** The wallpaper behind the page, for the pictures to sit on; a neutral ground when there is none yet. */
const wallpaper = () => document.getElementById('bg-zoom-layer')?.style.backgroundImage ?? '';

interface Props {
  onClose: () => void;
  initialView?: TemplatesView;
}

export function TemplatesDialog({ onClose, initialView = 'builtin' }: Props) {
  // Settings can only take focus once the window has gone, so a way there is followed after closing.
  const signingIn = useRef(false);
  const win = useLibraryWindow(() => {
    onClose();
    if (signingIn.current) document.dispatchEvent(new CustomEvent(SETTINGS_EVENT.OPEN_ACCOUNT));
  });
  const [view, setView] = useState(initialView);
  const saved = useSettingsSection('templates').saved?.length ?? 0;
  const { status, say } = useStatus();
  const [wall] = useState(wallpaper);

  return (
    <LibraryWindow
      win={win}
      className="templates-window"
      title="Templates"
      closeLabel="Close templates"
      icon={<LayoutTemplate size={22} aria-hidden="true" />}
    >
      {/* One rule rather than a style on every picture: an uploaded wallpaper is a very long data URL. */}
      {wall && <style>{`.templates-window .tpl-preview { background-image: ${wall}; }`}</style>}
      <p className="library-window-hint">{VIEWS.find((v) => v.id === view)?.hint}</p>
      <div className="library-window-columns">
        <div className="library-window-side">
          <nav className="library-window-nav" aria-label="Templates">
            {VIEWS.map((v) => (
              <button key={v.id} type="button" aria-pressed={v.id === view} onClick={() => setView(v.id)}>
                {v.label}
                {v.id === 'mine' && (
                  <span className="tpl-nav-count">
                    {saved}/{MAX_SAVED_TEMPLATES}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </div>
        <div className="tpl-main">
          {view === 'builtin' && <BuiltInView say={say} />}
          {view === 'mine' && <MineView say={say} />}
          {view === 'community' && <CommunityView say={say} />}
          {view === 'publish' && (
            <PublishView
              say={say}
              onBrowse={() => setView('community')}
              onSignIn={() => {
                signingIn.current = true;
                win.requestClose();
              }}
            />
          )}
          <StatusRegion status={status} say={say} />
        </div>
      </div>
    </LibraryWindow>
  );
}
