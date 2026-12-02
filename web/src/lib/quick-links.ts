/** Pure helpers for the quick-links dock, shared by the menu, keyboard and drag. */

export const DOCK_ITEMS_PER_ROW = 9;

/** `items` with the item at `from` moved to position `to` (clamped). */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  if (from < 0 || from >= items.length) return next;
  const target = Math.max(0, Math.min(items.length - 1, to));
  if (target === from) return next;
  const [item] = next.splice(from, 1);
  next.splice(target, 0, item as T);
  return next;
}

/** "GitHub, position 3 of 8" - spoken after every move. */
export function describePosition(name: string, index: number, total: number): string {
  return `${name}, position ${index + 1} of ${total}`;
}
