import { useRef, useEffect, useState, type ReactNode } from 'react';
import { CalendarDays, GitPullRequest, History, LayoutList, ListTodo, Mail, Music } from 'lucide-react';
import { useSidebar } from '../../hooks/useSidebar';
import { useSettings } from '../../contexts/SettingsContext';
import { TodoSection } from '../sidebar/TodoSection';
import { CalendarSection } from '../sidebar/CalendarSection';
import { SpotifyTopTracks } from '../spotify/SpotifyTopTracks';
import { useSpotifyAccess } from '../../hooks/useSpotifyAccess';
import { HistorySection } from '../sidebar/HistorySection';
import { GmailWidget } from '../gmail/GmailWidget';
import { GitHubWidget } from '../github/GitHubWidget';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { useLiquidGlass } from '../../hooks/useLiquidGlass';
import { LAYOUT_EVENT } from '../../lib/settings-events';
import { useSectionsOnGrid } from '../../hooks/useDashboardLayout';
import { localStore } from '../../lib/chrome-storage';
import {
  SIDEBAR_SECTION_IDS,
  SIDEBAR_TAB_KEY,
  isSidebarSection,
  sectionShown,
  type SidebarSectionId,
} from '../../lib/sidebar-sections';
import { Tabs, type TabItem } from '../ui/Tabs';

/** More tabs than this and only their icons fit the panel's width. */
const ICON_ONLY_ABOVE = 3;

const ICON = { size: 16, strokeWidth: 1.8, 'aria-hidden': true } as const;

const SECTIONS: Record<SidebarSectionId, { label: string; icon: ReactNode; render: () => ReactNode }> = {
  history: { label: 'History', icon: <History {...ICON} />, render: () => <HistorySection /> },
  todo: { label: 'Tasks', icon: <ListTodo {...ICON} />, render: () => <TodoSection /> },
  calendar: { label: 'Calendar', icon: <CalendarDays {...ICON} />, render: () => <CalendarSection /> },
  toptracks: { label: 'Top tracks', icon: <Music {...ICON} />, render: () => <SpotifyTopTracks /> },
  gmail: { label: 'Gmail', icon: <Mail {...ICON} />, render: () => <GmailWidget /> },
  github: { label: 'GitHub', icon: <GitPullRequest {...ICON} />, render: () => <GitHubWidget /> },
};

function Section({ id }: { id: SidebarSectionId }) {
  const { label, render } = SECTIONS[id];
  return <ErrorBoundary name={label}>{render()}</ErrorBoundary>;
}

export function RightSidebar() {
  const { isOpen, toggle, close } = useSidebar();
  const { settings } = useSettings();
  const spotify = useSpotifyAccess();
  // Sections drawn on the dashboard grid (#599) are shown there instead.
  const pinned = useSectionsOnGrid();
  const available = SIDEBAR_SECTION_IDS.filter((id) => !pinned.has(id) && sectionShown(id, settings, spotify.source));
  const [remembered, setRemembered] = useState<SidebarSectionId | null>(null);
  useEffect(() => {
    let live = true;
    void localStore.get<string | null>(SIDEBAR_TAB_KEY, null).then((id) => {
      if (live && id && isSidebarSection(id)) setRemembered(id);
    });
    return () => {
      live = false;
    };
  }, []);
  // A remembered tab that is gone (pinned, switched off) falls back to the
  // first one, and comes back when its section does.
  const selected = remembered && available.includes(remembered) ? remembered : available[0];
  const select = (id: SidebarSectionId) => {
    setRemembered(id);
    void localStore.set(SIDEBAR_TAB_KEY, id);
  };
  const containerRef = useRef<HTMLDivElement>(null);
  useLiquidGlass<HTMLDivElement>('panel', containerRef);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  // Same pattern as SettingsPanel: focus in on open (the selected tab, else the
  // first control), back to the toggle on close.
  useEffect(() => {
    const container = containerRef.current;
    if (isOpen) {
      (
        container?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ??
        container?.querySelector<HTMLElement>('.sidebar-content button, .sidebar-content input')
      )?.focus();
    } else if (wasOpen.current) {
      const active = document.activeElement;
      if (!active || active === document.body || container?.contains(active)) toggleRef.current?.focus();
    }
    wasOpen.current = isOpen;
  }, [isOpen]);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (isOpen && containerRef.current && !containerRef.current.contains(e.target as Node)) {
        close();
      }
    }
    // Escape, because with the close button gone this is the only way out for
    // anyone not using a mouse.
    function handleKey(e: KeyboardEvent) {
      if (isOpen && e.key === 'Escape') close();
    }
    // `mousedown` rather than `click`: a click whose target React unmounts
    // mid-gesture - deleting a todo, say - fails the `contains` check when it
    // finally fires, and the sidebar closed itself as a side effect.
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [isOpen, close]);

  return (
    <div
      ref={containerRef}
      className={`sidebar-container glass-panel${isOpen ? ' glass-panel--dark open' : ''}`}
      role={isOpen ? 'dialog' : undefined}
      aria-label={isOpen ? 'Sidebar' : undefined}
    >
      <button
        ref={toggleRef}
        type="button"
        className="sidebar-btn-icon"
        aria-label="Open sidebar"
        aria-expanded={isOpen}
        inert={isOpen}
        onClick={(e) => {
          e.stopPropagation();
          toggle();
        }}
      >
        <LayoutList size={20} aria-hidden="true" />
      </button>

      <div className="sidebar-panel-content" inert={!isOpen}>
        {available.length > 1 ? (
          <Tabs
            tabs={available.map((id): TabItem<SidebarSectionId> => ({
              id,
              label: SECTIONS[id].label,
              icon: SECTIONS[id].icon,
            }))}
            selected={selected}
            onSelect={select}
            label="Sidebar sections"
            iconOnly={available.length > ICON_ONLY_ABOVE}
            className="sidebar-tabs"
            panelClassName="sidebar-content sidebar-tabpanel"
          >
            {(id) => <Section key={id} id={id} />}
          </Tabs>
        ) : (
          <div className="sidebar-content">
            {selected ? (
              <Section id={selected} />
            ) : (
              <p className="settings-hint sidebar-empty-hint">
                Nothing else to show here: your pinned sections are on the dashboard.{' '}
                <button
                  type="button"
                  className="auth-required-link"
                  onClick={() => {
                    close();
                    document.dispatchEvent(new CustomEvent(LAYOUT_EVENT.EDIT));
                  }}
                >
                  Arrange widgets
                </button>
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
