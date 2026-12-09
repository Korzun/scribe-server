import { Card, Text } from '@korzun/design/component';
import { Button } from '@korzun/design/control';
import { useState } from 'react';

import { RegenerateCodesModal } from '~/control';

export type RecoveryCodesCardProps = {
  /** Undefined while the library loads. */
  remaining?: number;
  /** The Secret Key this browser remembers; null asks for it in the dialog. */
  remembered: CryptoKey | null;
  /** Asks the page to refetch the count after new codes were made. */
  onChanged: () => void;
};

export const ABOUT =
  'A recovery code replaces a forgotten password, once, together with the Secret Key.';

/**
 * The recovery codes left, with Regenerate in the header. Regenerating (spec
 * §9) happens in `RegenerateCodesModal`: the password, then the new codes.
 */
export const RecoveryCodesCard = ({ remaining, remembered, onChanged }: RecoveryCodesCardProps) => {
  const [open, setOpen] = useState(false);

  return (
    <Card
      title="Recovery codes"
      subTitle={remaining === undefined ? undefined : `${remaining} remaining`}
      headerAction={[
        <Button key="regenerate" type="link" danger onClick={() => setOpen(true)}>
          Regenerate
        </Button>,
      ]}
    >
      <Text tone="secondary">{ABOUT}</Text>
      <RegenerateCodesModal
        open={open}
        remembered={remembered}
        onClose={() => setOpen(false)}
        onRegenerated={onChanged}
      />
    </Card>
  );
};
