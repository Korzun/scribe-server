import { useToast } from '@korzun/design/toast';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { ApiResult } from '~/lib/api';

export type Loaded<T> = {
  /** Undefined until the first load succeeds; kept through a later failure. */
  value?: T;
  /** The last load failed. */
  failed: boolean;
  /** When `value` arrived, so relative times stay stable between renders. */
  loadedAt: number;
};

/**
 * Loads one resource on mount and on `refresh()`. Only the latest request may
 * write state, and nothing writes after unmount, so a slow earlier answer can
 * never overwrite a newer one. A failure toasts `failure`, unless it is null.
 */
export const useLoaded = <T>(
  load: () => Promise<ApiResult<T>>,
  failure: string | null
): [Loaded<T>, () => Promise<void>] => {
  const toast = useToast();
  const [state, setState] = useState<Loaded<T>>(() => ({ failed: false, loadedAt: Date.now() }));
  const latest = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    const request = ++latest.current;
    const result = await load();
    if (!mounted.current || request !== latest.current) return;
    if (result.ok) {
      setState({ value: result.body, failed: false, loadedAt: Date.now() });
    } else {
      setState((prev) => ({ ...prev, failed: true }));
      if (failure !== null) toast(failure, 'error');
    }
  }, [load, failure, toast]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return [state, refresh];
};
