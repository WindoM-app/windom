import {
  WIDGETS,
  sanitizeLayout,
  BIG_COLS,
  STORED_ROWS,
  type GridItem,
  type WidgetId,
} from '../../../lib/dashboard-grid';

/** The places of a tile and nothing else: what a community summary's `preview` carries. */
export type PreviewRect = Pick<GridItem, 'x' | 'y' | 'w' | 'h'> & { i: string };

/**
 * A small picture of the grid: one block per widget, where it sits.
 * With `shown`, the layout is sanitised and only those widgets are drawn (a built-in or saved
 * template). Without it the rects are drawn as they are (a community summary, already checked by the server).
 */
export function LayoutPreview({ layout, shown }: { layout: readonly PreviewRect[]; shown?: Set<WidgetId> }) {
  const items: PreviewRect[] = shown
    ? sanitizeLayout(layout as GridItem[], BIG_COLS, STORED_ROWS, false, [...shown]).filter((g) => shown.has(g.i))
    : [...layout];
  return (
    <div
      className="template-preview"
      aria-hidden="true"
      style={{ '--preview-cols': BIG_COLS, '--preview-rows': STORED_ROWS } as React.CSSProperties}
    >
      {items.map((g) => (
        <span
          key={g.i}
          className={`template-preview-block template-preview-${g.i}`}
          style={{ gridColumn: `${g.x + 1} / span ${g.w}`, gridRow: `${g.y + 1} / span ${g.h}` }}
          title={WIDGETS[g.i as WidgetId]?.label ?? g.i}
        />
      ))}
    </div>
  );
}
