import { Clock, LayoutGrid, Search, Terminal } from 'lucide-react';
import type { Suggestion } from './suggestions';

const ICON = { size: 15, strokeWidth: 1.8 } as const;

/** The leading icon of a suggestion row: the command's own, a tab's favicon, history, or search. */
export function SuggestionIcon({ suggestion: s }: { suggestion: Suggestion }) {
  if (s.kind === 'command') return s.Icon ? <s.Icon {...ICON} /> : <Terminal {...ICON} />;
  if (s.kind === 'tab') {
    return s.favicon ? (
      <img src={s.favicon} className="suggestion-favicon" alt="" loading="lazy" />
    ) : (
      <LayoutGrid {...ICON} />
    );
  }
  if (s.kind === 'history') return <Clock {...ICON} />;
  return <Search {...ICON} />;
}
