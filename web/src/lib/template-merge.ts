/**
 * Saved templates from two places become one list: nothing is lost. With the list both last agreed
 * on (`base`), a delete or an edit made on one side only wins; without it both sides are kept.
 * The result may pass the cap - the user deletes what they do not want.
 */
import type { SavedTemplate } from './dashboard-grid';
import { migrateTemplate } from './grid-engine/migrate';
import { placesOf, stable } from './look';
import { TEMPLATES, uniqueName } from './templates';

function body(t: SavedTemplate) {
  const m = migrateTemplate(t);
  const pinned = [...(m.pinned ?? [])].sort();
  return {
    wide: stable([...placesOf(m.items, false, pinned).values()]),
    narrow: m.small === undefined ? undefined : stable([...placesOf(m.small, true, pinned).values()]),
    rest: stable({ pinned, off: [...(m.off ?? [])].sort(), settings: m.settings }),
  };
}

/** The same name, layout and settings; a side that does not know the narrow layout does not disagree about it. */
function same(a: SavedTemplate, b: SavedTemplate): boolean {
  const x = body(a);
  const y = body(b);
  const narrow = x.narrow === undefined || y.narrow === undefined || x.narrow === y.narrow;
  return a.name === b.name && x.wide === y.wide && x.rest === y.rest && narrow;
}

/** Whether two lists hold exactly the same templates, narrow layouts included. */
export function sameTemplates(a: readonly SavedTemplate[], b: readonly SavedTemplate[]): boolean {
  return (
    a.length === b.length &&
    a.every((t, i) => {
      const o = b[i]!;
      return t.id === o.id && same(t, o) && (t.small === undefined) === (o.small === undefined);
    })
  );
}

/** `win`, with the narrow layout `other` knows when `win` does not. */
const keepNarrow = (win: SavedTemplate, other: SavedTemplate): SavedTemplate =>
  win.small === undefined && other.small !== undefined ? { ...win, small: other.small } : win;

export function mergeTemplates(
  local: readonly SavedTemplate[],
  remote: readonly SavedTemplate[],
  base: readonly SavedTemplate[] = [],
): SavedTemplate[] {
  const find = (list: readonly SavedTemplate[], id: string) => list.find((t) => t.id === id);
  const untouched = (t: SavedTemplate) => {
    const agreed = find(base, t.id);
    return !!agreed && same(t, agreed);
  };
  const out: SavedTemplate[] = [];
  const forks: SavedTemplate[] = [];
  for (const theirs of remote) {
    const mine = find(local, theirs.id);
    if (!mine) {
      if (!untouched(theirs)) out.push(theirs); // else deleted here
    } else if (same(mine, theirs) || untouched(mine)) out.push(keepNarrow(theirs, mine));
    else if (untouched(theirs)) out.push(keepNarrow(mine, theirs));
    else {
      out.push(theirs);
      forks.push({ ...mine, id: `mine-${crypto.randomUUID().slice(0, 8)}` });
    }
  }
  const rest = local.filter((t) => !find(remote, t.id) && !untouched(t));
  for (const t of [...rest, ...forks]) {
    // Saved twice, once on each side: one is enough.
    if (out.some((o) => same(o, t))) continue;
    const name = uniqueName(t.name, [...out.map((o) => o.name), ...TEMPLATES.map((b) => b.name)]);
    out.push(name === t.name ? t : { ...t, name });
  }
  return out;
}
