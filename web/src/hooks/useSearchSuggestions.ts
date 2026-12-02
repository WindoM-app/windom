import { useEffect, useState } from 'react';
import { SUGGESTIONS_DEBOUNCE_MS } from '../lib/timing-constants';
import { fetchSuggestions, type Suggestion } from '../components/search/suggestions';

/**
 * Suggestions for what is typed in the search overlay, fetched once typing
 * pauses. `query` null (command mode, or nothing typed) means none. A reply
 * that arrives after the query changed is dropped.
 */
export function useSearchSuggestions(query: string | null, historyEnabled: boolean) {
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);

  useEffect(() => {
    if (query === null) {
      setSuggestions([]);
      return;
    }
    let current = true;
    const timer = setTimeout(async () => {
      const found = await fetchSuggestions(query, historyEnabled);
      if (current) setSuggestions(found);
    }, SUGGESTIONS_DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, historyEnabled]);

  return suggestions;
}
