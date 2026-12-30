import { lazy, Suspense, useCallback, useState } from 'react';
import { useDashboardLayout } from '../../hooks/useDashboardLayout';
import { useHoldToEdit } from '../../hooks/useHoldToEdit';
import { GRID_GAP, WIDGET_IDS, WIDGETS, alignFor, type GridItem } from '../../lib/dashboard-grid';
import { tileProps } from '../../lib/grid-engine/tile';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { WIDGET_CONTENT } from './widget-content';
import { EditCoachMark } from './EditCoachMark';
import { UnfitChip } from './UnfitChip';
import { GlassTile } from './GlassTile';

// The editor is loaded only when someone arranges widgets.
const LayoutEditor = lazy(() => import('./LayoutEditor').then((m) => ({ default: m.LayoutEditor })));

/** Tiles keep one order in the DOM: moving an element would reload what is in it (an iframe). */
const inFixedOrder = (items: GridItem[]) =>
  [...items].sort((a, b) => WIDGET_IDS.indexOf(a.i) - WIDGET_IDS.indexOf(b.i));

/**
 * The page's widgets, each in its cells of a grid that fills the window (#591).
 * Drawn with CSS Grid: showing the layout needs no library and no measuring.
 * Edit mode is the same grid and the same tiles, never remounted or resized: the
 * editor only says where they are and lays its own frames over them.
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
  const [draft, setDraft] = useState<GridItem[] | null>(null);
  const done = useCallback(() => {
    setDraft(null);
    stopEditing();
  }, [stopEditing]);
  const hold = useHoldToEdit(!editing);
  const drawn = editing && draft ? draft : layout;
  return (
    <main
      id="main-content"
      className={editing ? 'dashboard-grid dashboard-grid-editing' : 'dashboard-grid'}
      tabIndex={-1}
      style={
        { '--grid-cols': shape.cols, '--grid-rows': shape.rows, '--grid-gap': `${GRID_GAP}px` } as React.CSSProperties
      }
      {...hold}
    >
      <h1 className="sr-only">{editing ? 'WindoM new tab: arranging widgets' : 'WindoM new tab'}</h1>
      {inFixedOrder(drawn).map((item) => (
        <GlassTile
          key={item.i}
          {...tileProps(item, drawn, alignFor(item), {
            style: { gridColumn: `${item.x + 1} / span ${item.w}`, gridRow: `${item.y + 1} / span ${item.h}` },
            grid: shape,
          })}
          inert={editing}
        >
          <ErrorBoundary name={WIDGETS[item.i].label} silent>
            {WIDGET_CONTENT[item.i]()}
          </ErrorBoundary>
        </GlassTile>
      ))}
      {editing ? (
        <>
          <Suspense>
            <LayoutEditor
              shape={shape}
              layout={layout}
              width={width}
              height={height}
              onSave={save}
              onResetShared={resetShared}
              onDone={done}
              onDraft={setDraft}
              hidden={hidden}
              hide={hide}
              show={show}
              remembered={remembered}
            />
          </Suspense>
          <EditCoachMark />
        </>
      ) : (
        <UnfitChip ids={unfit} />
      )}
    </main>
  );
}
