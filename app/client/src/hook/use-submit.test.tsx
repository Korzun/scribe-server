import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useSubmit } from './use-submit';

describe('useSubmit', () => {
  it('drops a submit while one is in flight, then runs again once it settles', async () => {
    let finish: () => void = () => undefined;
    const run = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const { result } = renderHook(() => useSubmit(run));

    act(() => result.current[0]());
    expect(result.current[1]).toBe(true);
    act(() => result.current[0]());
    expect(run).toHaveBeenCalledTimes(1);

    await act(async () => finish());
    expect(result.current[1]).toBe(false);
    act(() => result.current[0]());
    expect(run).toHaveBeenCalledTimes(2);
    await act(async () => finish());
  });

  it('prevents the form default, logs a failed run and clears pending', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const run = vi.fn(() => Promise.reject(new Error('x')));
    const { result } = renderHook(() => useSubmit(run));
    const preventDefault = vi.fn();
    await act(async () => result.current[0]({ preventDefault } as never));
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledWith(new Error('x'));
    expect(result.current[1]).toBe(false);
    error.mockRestore();
  });
});
