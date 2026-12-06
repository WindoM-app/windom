import { lazy, Suspense } from 'react';
import { useDashboardLayout } from '../../hooks/useDashboardLayout';
import { GRID_GAP, WIDGETS, alignFor } from '../../lib/dashboard-grid';
import { tileProps } from '../../lib/grid-engine/tile';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { WIDGET_CONTENT } from './widget-content';
import { EditCoachMark } from './EditCoachMark';
import { UnfitChip } from './UnfitChip';
import { GlassTile } from './GlassTile';

// The drag-and-drop library is loaded only when someone arranges widgets.
const LayoutEditor = lazy(() => import('./LayoutEditor').then((m) => ({ default: m.LayoutEditor })));

/**
 * The page's widgets, each in its cells of a grid that fills the window (#591).
 * Drawn with CSS Grid: showing the layout needs no library and no measuring.
 * Overlays, the settings button, the sidebar and the photo credit stay outside it.
 */
export function DashboardGrid() {
  const {
    shape,
    layout,
    width,
    height,
    editing,
    stopEditing,
    save,
    hidden,
    hide,
    show,
    remembered,
    unfit,
    resetShared,
  } = useDashboardLayout();
  if (editing) {
    return (
      <main id="main-content" className="dashboard-grid dashboard-grid-editing" tabIndex={-1}>
        <h1 className="sr-only">WindoM new tab: arranging widgets</h1>
        <Suspense>
          <LayoutEditor
            shape={shape}
            layout={layout}
            width={width}
            height={height}
            onSave={save}
            onResetShared={resetShared}
            onDone={stopEditing}
            hidden={hidden}
            hide={hide}
            show={show}
            remembered={remembered}
          />
        </Suspense>
        <EditCoachMark />
      </main>
    );
  }
  return (
    <main
      id="main-content"
      className="dashboard-grid"
      tabIndex={-1}
      style={
        { '--grid-cols': shape.cols, '--grid-rows': shape.rows, '--grid-gap': `${GRID_GAP}px` } as React.CSSProperties
      }
    >
      <h1 className="sr-only">WindoM new tab</h1>
      {layout.map((item) => (
        <GlassTile
          key={item.i}
          {...tileProps(item, layout, alignFor(item), {
            style: { gridColumn: `${item.x + 1} / span ${item.w}`, gridRow: `${item.y + 1} / span ${item.h}` },
            grid: shape,
          })}
        >
          <ErrorBoundary name={WIDGETS[item.i].label} silent>
            {WIDGET_CONTENT[item.i]()}
          </ErrorBoundary>
        </GlassTile>
      ))}
      <UnfitChip ids={unfit} />
    </main>
  );
}
