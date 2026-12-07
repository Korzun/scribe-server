import { Card, Space, Text } from '@korzun/design/component';
import { Button, TextInput } from '@korzun/design/control';
import { useToast } from '@korzun/design/toast';
import { useId, useState } from 'react';

import { useSubmit } from '~/hook/use-submit';
import { parseSecretKey } from '~/lib/codes';
import { keyFailure } from '~/lib/key-failure';
import { useLibraryKey, type LockReason } from '~/provider/library-key';

export type UnlockCardProps = {
  /** The Secret Key this browser remembers; null asks for it too. */
  remembered: string | null;
  /** Why it is locked: the card says so first. */
  reason: LockReason;
};

/** Why the password is needed, in the owner's terms. */
export const REASON: Record<LockReason, string> = {
  new: 'Unlock meetings in this browser to read them.',
  idle: 'Locked after an hour without activity.',
  manual: 'Locked with Lock now.',
  ended: 'This browser was locked by the vault.',
};

export const ABOUT =
  'Your meetings are encrypted with keys only you hold. Enter your password to read them in this browser.';

/**
 * The meeting pages while the library is locked (web library design §1):
 * the password unwraps the Library Key here, in the browser, and parks it
 * with this session so reloads and new tabs need nothing more for an hour.
 */
export const UnlockCard = ({ remembered, reason }: UnlockCardProps) => {
  const formId = useId();
  const toast = useToast();
  const { unlock } = useLibraryKey();
  const [password, setPassword] = useState<string | undefined>();
  const [secretKey, setSecretKey] = useState<string | undefined>();
  const incomplete = !password || (remembered === null && !secretKey);

  const [submit, pending] = useSubmit(async () => {
    if (incomplete) return;
    const key = parseSecretKey(remembered ?? secretKey ?? '');
    if (key === null) {
      toast("That doesn't look like a Secret Key", 'error');
      return;
    }
    const result = await unlock(password, key);
    if (!result.ok) toast(keyFailure(result), 'error');
  });

  return (
    <Card
      title="Meetings are locked"
      footer={
        <Button type="primary" submit form={formId} loading={pending} disabled={incomplete}>
          Unlock
        </Button>
      }
    >
      <form id={formId} onSubmit={submit}>
        <Space direction="vertical" gap="xxl">
          <Space direction="vertical" gap="xs">
            <Text weight="medium">{REASON[reason]}</Text>
            <Text tone="secondary">{ABOUT}</Text>
          </Space>
          <Space direction="vertical" gap="md">
            <TextInput
              name="password"
              label="Password"
              password
              autoComplete="current-password"
              value={password}
              onChange={setPassword}
            />
            {remembered === null && (
              <TextInput
                name="secret-key"
                label="Secret Key"
                autoCapitalize="characters"
                autoComplete="off"
                value={secretKey}
                onChange={setSecretKey}
              />
            )}
          </Space>
        </Space>
      </form>
    </Card>
  );
};
