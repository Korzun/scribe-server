import { ThemeProvider } from '@korzun/design/theme';
import { ToastProvider } from '@korzun/design/toast';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { ApiResult } from '~/lib/api';

import { useLoaded } from './use-loaded';

const wrapper = ({ children }: { children: ReactNode }) => (
  <ThemeProvider>
    <ToastProvider>{children}</ToastProvider>
  </ThemeProvider>
);
const ok = <T,>(body: T): ApiResult<T> => ({ ok: true, status: 200, body });

describe('useLoaded', () => {
  it('loads on mount and keeps the last value through a failed refresh', async () => {
    const load = vi
      .fn<() => Promise<ApiResult<string>>>()
      .mockResolvedValueOnce(ok('first'))
      .mockResolvedValueOnce({ ok: false, status: 500, error: 'x' });
    const { result } = renderHook(() => useLoaded(load, null), { wrapper });

    await waitFor(() => expect(result.current[0].value).toBe('first'));
    await act(() => result.current[1]());
    expect(result.current[0]).toMatchObject({ value: 'first', failed: true });
  });

  it('a slow earlier response cannot overwrite a newer one', async () => {
    let releaseFirst: (r: ApiResult<string>) => void = () => undefined;
    const load = vi
      .fn<() => Promise<ApiResult<string>>>()
      .mockReturnValueOnce(new Promise((resolve) => (releaseFirst = resolve)))
      .mockResolvedValueOnce(ok('fresh'));
    const { result } = renderHook(() => useLoaded(load, null), { wrapper });

    await act(() => result.current[1]());
    expect(result.current[0].value).toBe('fresh');

    await act(async () => releaseFirst(ok('stale')));
    expect(result.current[0].value).toBe('fresh');
  });
});
