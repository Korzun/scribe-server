import { Card, Text } from '@korzun/design/component';
import { Button, CopyField } from '@korzun/design/control';
import { KeyIcon } from '@korzun/design/icon/outline';
import { useState } from 'react';

export type SecretKeyCardProps = {
  /** The Secret Key this browser remembers, or null. */
  remembered: string | null;
  /** Forgets it on this browser. */
  onForget: () => void;
};

export const NOT_REMEMBERED =
  'Not remembered on this browser. Type it when you sign in, and this browser remembers it again.';

/**
 * The Secret Key this browser remembers after a sign-in, laid out like
 * Bookplate's device password: one inline copy field, Reveal in the header,
 * Forget in the footer. The field is a `secret` whose `revealed` the card
 * owns, so while hidden the key is dots, not in the page or a hover title,
 * and Copy still copies it.
 */
export const SecretKeyCard = ({ remembered, onForget }: SecretKeyCardProps) => {
  const [revealed, setRevealed] = useState(false);

  if (remembered === null) {
    return (
      <Card title="Secret Key">
        <Text tone="muted">{NOT_REMEMBERED}</Text>
      </Card>
    );
  }

  return (
    <Card
      title="Secret Key"
      headerAction={[
        <Button key="reveal" type="link" onClick={() => setRevealed((r) => !r)}>
          {revealed ? 'Hide' : 'Reveal'}
        </Button>,
      ]}
      footer={
        <Button
          danger
          onClick={() => {
            setRevealed(false);
            onForget();
          }}
        >
          Forget on this browser
        </Button>
      }
    >
      <CopyField
        layout="inline"
        prefix={KeyIcon}
        value={remembered}
        secret
        revealed={revealed}
        copyLabel="Copy Secret Key"
      />
    </Card>
  );
};
