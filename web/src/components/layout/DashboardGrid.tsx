import type { ReactNode } from 'react';
import { useDashboardLayout } from '../../hooks/useDashboardLayout';
import { WIDGETS, type WidgetId } from '../../lib/dashboard-grid';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { WeatherWidget } from '../weather/WeatherWidget';
import { DockBar } from '../links/DockBar';
import { SpotifyPlayer } from '../spotify/SpotifyPlayer';
import { SpotifyEmbed } from '../spotify/SpotifyEmbed';
import { Clock } from '../clock/Clock';
import { Greeting } from '../clock/Greeting';
import { FinanceDashboards } from '../finance/FinanceDashboards';
import { FocusInput } from '../focus/FocusInput';
import { FocusPresets } from '../focus/FocusPresets';
import { QuoteDisplay } from '../quotes/QuoteDisplay';

const CONTENT: Record<WidgetId, () => ReactNode> = {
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
  player: () => <SpotifyEmbed />,
};

/**
 * The page's widgets, each in its cells of a grid that fills the window (#591).
 * Drawn with CSS Grid: showing the layout needs no library and no measuring.
 * Overlays, the settings button, the sidebar and the photo credit stay outside it.
 */
export function DashboardGrid() {
  const { shape, layout } = useDashboardLayout();
  return (
    <main
      id="main-content"
      className="dashboard-grid"
      tabIndex={-1}
      style={{ '--grid-cols': shape.cols, '--grid-rows': shape.rows } as React.CSSProperties}
    >
      <h1 className="sr-only">WindoM new tab</h1>
      {layout.map((item) => (
        <div
          key={item.i}
          className={`grid-tile grid-tile-${item.i}`}
          data-align={WIDGETS[item.i].align}
          style={{ gridColumn: `${item.x + 1} / span ${item.w}`, gridRow: `${item.y + 1} / span ${item.h}` }}
        >
          <ErrorBoundary name={WIDGETS[item.i].label} silent>
            {CONTENT[item.i]()}
          </ErrorBoundary>
        </div>
      ))}
    </main>
  );
}
