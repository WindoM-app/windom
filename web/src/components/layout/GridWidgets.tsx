import { useRef, useState, type ReactNode } from 'react';
import { Search } from 'lucide-react';
import { useSettings } from '../../contexts/SettingsContext';
import { useLiquidGlass } from '../../hooks/useLiquidGlass';
import { useSpotifyAccess } from '../../hooks/useSpotifyAccess';
import { ENGINE_LABELS, destinationFor } from '../../lib/search-engines';
import { sectionShown } from '../../lib/sidebar-sections';
import { TodoSection } from '../sidebar/TodoSection';
import { CalendarSection } from '../sidebar/CalendarSection';
import { HistorySection } from '../sidebar/HistorySection';
import { SpotifyTopTracks } from '../spotify/SpotifyTopTracks';
import { GmailWidget } from '../gmail/GmailWidget';
import { GitHubWidget } from '../github/GitHubWidget';

/**
 * A sidebar section on the grid (#599). In the sidebar they sit on its glass;
 * here each gets a pane of its own and scrolls inside its tile. A section with
 * nothing to show renders nothing, and `.grid-card:empty` hides the pane.
 */
function GridCard({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLiquidGlass<HTMLDivElement>('panel', ref);
  return (
    <div ref={ref} className="grid-card glass-panel">
      <div className="grid-card-scroll">{children}</div>
    </div>
  );
}

export function TodoCard() {
  const { settings } = useSettings();
  return sectionShown('todo', settings) ? (
    <GridCard>
      <TodoSection />
    </GridCard>
  ) : null;
}

export function CalendarCard() {
  const { settings } = useSettings();
  return sectionShown('calendar', settings) ? (
    <GridCard>
      <CalendarSection />
    </GridCard>
  ) : null;
}

export function HistoryCard() {
  const { settings } = useSettings();
  return sectionShown('history', settings) ? (
    <GridCard>
      <HistorySection />
    </GridCard>
  ) : null;
}

export function TopTracksCard() {
  const { settings } = useSettings();
  const spotify = useSpotifyAccess();
  return sectionShown('toptracks', settings, spotify.source) ? (
    <GridCard>
      <SpotifyTopTracks />
    </GridCard>
  ) : null;
}

export function GmailCard() {
  const { settings } = useSettings();
  return sectionShown('gmail', settings) ? (
    <GridCard>
      <GmailWidget />
    </GridCard>
  ) : null;
}

export function GitHubCard() {
  const { settings } = useSettings();
  return sectionShown('github', settings) ? (
    <GridCard>
      <GitHubWidget />
    </GridCard>
  ) : null;
}

/** A search box on the page: a web address opens, anything else is searched for, in this tab. */
export function SearchWidget() {
  const { settings } = useSettings();
  const [value, setValue] = useState('');
  const engine = settings.general.searchEngine;
  return (
    <form
      className="grid-search glass-panel"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        if (!value.trim()) return;
        window.location.href = destinationFor(value, engine);
      }}
    >
      <Search size={18} aria-hidden="true" />
      <input
        className="grid-search-input"
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={`Search ${ENGINE_LABELS[engine]} or type an address`}
        title={`Search ${ENGINE_LABELS[engine]} or type an address`}
        aria-label={`Search with ${ENGINE_LABELS[engine]} or type a web address`}
        enterKeyHint="go"
        spellCheck={false}
      />
    </form>
  );
}
