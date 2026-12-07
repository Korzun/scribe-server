import { Card, Text } from '@korzun/design/component';
import { Button } from '@korzun/design/control';

import { useLibraryKey } from '~/provider/library-key';

export const UNLOCKED_ABOUT =
  'Meetings are unlocked in this browser. They lock after an hour without use, and when you sign out.';
export const LOCKED_ABOUT =
  'Meetings are locked in this browser. Opening one asks for your password.';

/**
 * Whether this browser can read meetings (web library design §1), with Lock
 * now in the header while it can. Locking drops the Library Key from every
 * tab, deletes the device key, and asks the vault to delete the parked
 * bundle; the browser stays signed in.
 */
export const LibraryLockCard = () => {
  const { state, lock } = useLibraryKey();
  const unlocked = state.status === 'unlocked';

  return (
    <Card
      title="Meetings"
      subTitle={unlocked ? 'Unlocked' : state.status === 'locked' ? 'Locked' : undefined}
      headerAction={
        unlocked
          ? [
              <Button key="lock" type="link" onClick={() => void lock()}>
                Lock now
              </Button>,
            ]
          : undefined
      }
    >
      <Text tone="secondary">{unlocked ? UNLOCKED_ABOUT : LOCKED_ABOUT}</Text>
    </Card>
  );
};
