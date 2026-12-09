import { Page } from '@korzun/design/component';
import { Button } from '@korzun/design/control';
import { useToast } from '@korzun/design/toast';
import { useState } from 'react';

import {
  ChangePasswordCard,
  LibraryCard,
  LibraryLockCard,
  RecoveryCodesCard,
  SecretKeyCard,
} from '~/component';
import { useLoaded } from '~/hook/use-loaded';
import { loadLibrary, purgeDeleted } from '~/lib/dashboard';
import { forgetSecretKey, recallSecretKey } from '~/lib/secret-key-store';
import { useAuth } from '~/provider/auth';

/**
 * What the library holds, the owner's keys (spec §3, §9), one card each, and
 * signing out. Every key
 * operation runs in the browser (`lib/account`); the password is asked for
 * each time and kept only for the length of the request. The Secret Key this
 * browser remembers fills in for the field, so forgetting it brings the field
 * back to the other cards.
 */
export const AccountPage = () => {
  const { signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const [remembered, setRemembered] = useState<string | null>(() => recallSecretKey());
  const [library, refresh] = useLoaded(loadLibrary, "Couldn't load the library");
  const toast = useToast();

  const purge = async () => {
    const result = await purgeDeleted();
    if (!result.ok) toast("Couldn't empty the deleted meetings", 'error');
    await refresh();
  };

  const forget = () => {
    forgetSecretKey();
    setRemembered(null);
  };

  return (
    <Page documentTitle="Account" bottomNav>
      <LibraryCard
        storage={library.value?.storage}
        failed={library.failed && !library.value}
        onPurge={purge}
      />
      <LibraryLockCard />
      <ChangePasswordCard remembered={remembered} />
      <RecoveryCodesCard
        remaining={library.value?.recoveryCodesRemaining}
        remembered={remembered}
        onChanged={() => void refresh()}
      />
      <SecretKeyCard remembered={remembered} onForget={forget} />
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
