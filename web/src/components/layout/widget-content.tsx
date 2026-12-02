import type { ReactNode } from 'react';
import type { WidgetId } from '../../lib/dashboard-grid';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { WeatherWidget } from '../weather/WeatherWidget';
import { DockBar } from '../links/DockBar';
import { SpotifyPlayer } from '../spotify/SpotifyPlayer';
import { SpotifyCorner } from '../spotify/NowPlayingCard';
import { Clock } from '../clock/Clock';
import { Greeting } from '../clock/Greeting';
import { FinanceDashboards } from '../finance/FinanceDashboards';
import { FocusInput } from '../focus/FocusInput';
import { FocusPresets } from '../focus/FocusPresets';
import { QuoteDisplay } from '../quotes/QuoteDisplay';
import { CalendarCard, GitHubCard, GmailCard, HistoryCard, SearchWidget, TodoCard, TopTracksCard } from './GridWidgets';

/** What each grid widget draws. A new widget adds its content here. */
export const WIDGET_CONTENT: Record<WidgetId, () => ReactNode> = {
  weather: () => <WeatherWidget />,
  links: () => <DockBar />,
  spotify: () => <SpotifyPlayer />,
  clock: () => (
    <div className="center-content-inner">
      <ErrorBoundary name="Clock">
        <Clock />
      </ErrorBoundary>
      <ErrorBoundary name="Greeting">
        <Greeting />
      </ErrorBoundary>
    </div>
  ),
  finance: () => <FinanceDashboards />,
  focus: () => (
    <>
      <ErrorBoundary name="Focus">
        <FocusInput />
      </ErrorBoundary>
      <ErrorBoundary name="Focus presets">
        <FocusPresets />
      </ErrorBoundary>
    </>
  ),
  quote: () => <QuoteDisplay />,
  player: () => <SpotifyCorner />,
  search: () => <SearchWidget />,
  todo: () => <TodoCard />,
  calendar: () => <CalendarCard />,
  history: () => <HistoryCard />,
  toptracks: () => <TopTracksCard />,
  gmail: () => <GmailCard />,
  github: () => <GitHubCard />,
};
