import { Page } from '@korzun/design/component';
import { Button } from '@korzun/design/control';
import { useToast } from '@korzun/design/toast';
import { useState } from 'react';

import { ChangePasswordCard, LibraryCard, RecoveryCodesCard } from '~/component';
import { useLoaded } from '~/hook/use-loaded';
import { useRememberedSecretKey } from '~/hook/use-remembered-secret-key';
import { loadLibrary, purgeDeleted } from '~/lib/dashboard';
import { useAuth } from '~/provider/auth';

/**
 * What the library holds, the owner's keys (spec §3, §9), one card each, and
 * signing out. Every key operation runs in the browser (`lib/account`); the
 * password is asked for each time and kept only for the length of the
 * request. The Secret Key this browser remembers (a key it cannot read back)
 * fills in for its field; forgetting it is on the sign-in page.
 */
export const AccountPage = () => {
  const { signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const remembered = useRememberedSecretKey();
  const [library, refresh] = useLoaded(loadLibrary, "Couldn't load the library");
  const toast = useToast();

  const purge = async () => {
    const result = await purgeDeleted();
    if (!result.ok) toast("Couldn't empty the deleted meetings", 'error');
    await refresh();
  };

  return (
    <Page documentTitle="Account" bottomNav>
      <LibraryCard
        storage={library.value?.storage}
        failed={library.failed && !library.value}
        onPurge={purge}
      />
      {/* Once it is known whether this browser remembers the Secret Key, so no field flashes. */}
      {remembered !== undefined && (
        <>
          <ChangePasswordCard remembered={remembered} />
          <RecoveryCodesCard
            remaining={library.value?.recoveryCodesRemaining}
            remembered={remembered}
            onChanged={() => void refresh()}
          />
        </>
      )}
      <Button
        danger
        loading={signingOut}
        onClick={() => {
          setSigningOut(true);
          void signOut();
        }}
      >
        Sign out
      </Button>
    </Page>
  );
};
