import { useCallback, useEffect, useRef, useState } from 'react';

/** One page of a newest-first list, and where the next, older page starts. */
export type ListPage<T, C> = { items: T[]; next: C | null };

export type PagedList<T, C> = {
  items: T[];
  /** Where the next, older page starts; null at the end. */
  next: C | null;
  loading: boolean;
  /** The last request failed: the first page, or the older one `loadMore` asked for. */
  failed: boolean;
  /** Loads the next, older page onto the end; does nothing while one loads or at the end. */
  loadMore: () => void;
};

/**
 * A newest-first log read a page at a time: the first page on mount (and
 * again when `fetchPage` changes), older ones on `loadMore`. `fetchPage`
 * resolves null when the request failed; keep it stable with `useCallback`.
 */
export function usePagedList<T, C>(
  fetchPage: (before: C | null) => Promise<ListPage<T, C> | null>
): PagedList<T, C> {
  const [state, setState] = useState<Omit<PagedList<T, C>, 'loadMore'>>({
    items: [],
    next: null,
    loading: true,
    failed: false,
  });
  // The fetch a result belongs to: a page for an earlier `fetchPage` is dropped.
  const current = useRef(fetchPage);
  const busy = useRef(false);

  useEffect(() => {
    current.current = fetchPage;
    busy.current = true;
    setState({ items: [], next: null, loading: true, failed: false });
    void fetchPage(null).then((page) => {
      if (current.current !== fetchPage) return;
      busy.current = false;
      setState(
        page === null
          ? { items: [], next: null, loading: false, failed: true }
          : { items: page.items, next: page.next, loading: false, failed: false }
      );
    });
  }, [fetchPage]);

  const loadMore = useCallback(() => {
    const before = state.next;
    if (busy.current || before === null) return;
    busy.current = true;
    const fetchFor = current.current;
    setState((prev) => ({ ...prev, loading: true, failed: false }));
    void fetchFor(before).then((page) => {
      if (current.current !== fetchFor) return;
      busy.current = false;
      setState((prev) =>
        page === null
          ? { ...prev, loading: false, failed: true }
          : {
              items: [...prev.items, ...page.items],
              next: page.next,
              loading: false,
              failed: false,
            }
      );
    });
  }, [state.next]);

  return { ...state, loadMore };
}
