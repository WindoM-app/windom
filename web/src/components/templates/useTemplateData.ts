import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { getCommunityData } from '../../lib/community-templates';
import type { SavedTemplate } from '../../lib/dashboard-grid';
import { isNewerVersion, migrateTemplate } from '../../lib/grid-engine/migrate';

/**
 * The full templates behind community summaries, fetched once each, for their
 * pictures only (applying fetches afresh). A failure keeps the plain picture.
 */
export function useTemplateData() {
  const [data, setData] = useState<Readonly<Record<string, SavedTemplate>>>({});
  const asked = useRef(new Set<string>());
  const load = useCallback((id: string) => {
    if (asked.current.has(id)) return;
    asked.current.add(id);
    getCommunityData(id)
      .then((full) => {
        if (!Array.isArray(full?.items) || isNewerVersion(full.v)) return;
        setData((have) => ({ ...have, [id]: migrateTemplate(full) }));
      })
      .catch(() => asked.current.delete(id)); // opening it large asks again
  }, []);
  return { data, load };
}

/** Calls `seen` once the element scrolls near the view. */
export function useWhenVisible<T extends Element>(seen: () => void): RefObject<T | null> {
  const ref = useRef<T>(null);
  const call = useRef(seen);
  useEffect(() => {
    call.current = seen;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        call.current();
      },
      { rootMargin: '200px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return ref;
}
