import { Card, Space } from '@korzun/design/component';
import { Button, TextInput } from '@korzun/design/control';
import { useToast } from '@korzun/design/toast';
import { useId, useState } from 'react';
import { useNavigate } from 'react-router';

import { useSubmit } from '~/hook/use-submit';
import { changePassword } from '~/lib/account';
import { keyFailure } from '~/lib/key-failure';
import { useAuth } from '~/provider/auth';
import { path } from '~/router';

export type ChangePasswordCardProps = {
  /** The Secret Key this browser remembers; null asks for it in the form. */
  remembered: CryptoKey | null;
};

export const MISMATCH = "The new passwords don't match";

/**
 * Changes the password (spec §9) in the browser: the current password and the
 * Secret Key unwrap the Library Key, which is rewrapped under the new one. The
 * server revokes every session with the old password, this one included, so
 * success signs out and goes to the sign-in page.
 */
export const ChangePasswordCard = ({ remembered }: ChangePasswordCardProps) => {
  const formId = useId();
  const toast = useToast();
  const navigate = useNavigate();
  const { signOut } = useAuth();
  const [current, setCurrent] = useState<string | undefined>();
  const [secretKey, setSecretKey] = useState<string | undefined>();
  const [next, setNext] = useState<string | undefined>();
  const [confirm, setConfirm] = useState<string | undefined>();

  const mismatch = !!confirm && confirm !== next;
  const incomplete = !current || !next || !confirm || (remembered === null && !secretKey);

  const [submit, pending] = useSubmit(async () => {
    if (incomplete || mismatch) return;
    const result = await changePassword({
      currentPassword: current,
      newPassword: next,
      secretKey: remembered ?? secretKey ?? '',
    });
    if (!result.ok) {
      toast(keyFailure(result), 'error');
      return;
    }
    await signOut();
    toast('Password changed — sign in again.', 'success');
    void navigate(path.login());
  });

  return (
    <Card
      title="Change password"
      footer={
        <Button
          type="primary"
          submit
          form={formId}
          loading={pending}
          disabled={incomplete || mismatch}
        >
          Change password
        </Button>
      }
    >
      <form id={formId} onSubmit={submit}>
        <Space direction="vertical" gap="md">
          <TextInput
            name="current-password"
            label="Current"
            password
            autoComplete="current-password"
            value={current}
            onChange={setCurrent}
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
          <TextInput
            name="new-password"
            label="New"
            password
            autoComplete="new-password"
            value={next}
            onChange={setNext}
          />
          <TextInput
            name="confirm-new-password"
            label="Confirm"
            password
            autoComplete="new-password"
            value={confirm}
            onChange={setConfirm}
            error={mismatch ? MISMATCH : undefined}
          />
        </Space>
      </form>
    </Card>
  );
};
