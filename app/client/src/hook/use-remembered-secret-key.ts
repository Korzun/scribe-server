import { useEffect, useState } from 'react';

import { loadSecretKey } from '~/lib/secret-key-store';

/**
 * The Secret Key this browser remembers: `undefined` while it loads, `null`
 * when there is none. Forms that need the Secret Key ask for it only when null.
 */
export function useRememberedSecretKey(): CryptoKey | null | undefined {
  const [remembered, setRemembered] = useState<CryptoKey | null | undefined>();
  useEffect(() => {
    let cancelled = false;
    void loadSecretKey().then((key) => {
      if (!cancelled) setRemembered(key);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return remembered;
}
