import { lazy, Suspense } from 'react';
import { useDashboardLayout } from '../../hooks/useDashboardLayout';
import { WIDGETS } from '../../lib/dashboard-grid';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { WIDGET_CONTENT } from './widget-content';

// The drag-and-drop library is loaded only when someone arranges widgets.
const LayoutEditor = lazy(() => import('./LayoutEditor').then((m) => ({ default: m.LayoutEditor })));

/**
 * The page's widgets, each in its cells of a grid that fills the window (#591).
 * Drawn with CSS Grid: showing the layout needs no library and no measuring.
 * Overlays, the settings button, the sidebar and the photo credit stay outside it.
 */
export function DashboardGrid() {
  const { shape, layout, width, editing, stopEditing, save } = useDashboardLayout();
  if (editing) {
    return (
      <main id="main-content" className="dashboard-grid dashboard-grid-editing" tabIndex={-1}>
        <h1 className="sr-only">WindoM new tab: arranging widgets</h1>
        <Suspense>
          <LayoutEditor shape={shape} layout={layout} width={width} onSave={save} onDone={stopEditing} />
        </Suspense>
      </main>
    );
  }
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
            {WIDGET_CONTENT[item.i]()}
          </ErrorBoundary>
        </div>
      ))}
    </main>
  );
}
