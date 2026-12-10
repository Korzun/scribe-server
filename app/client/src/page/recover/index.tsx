import { Card, ErrorMessage, Page, Space, Text } from '@korzun/design/component';
import { Button, TextInput } from '@korzun/design/control';
import { useToast } from '@korzun/design/toast';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { ScribeLogo, SignInBackground } from '~/component';
import { useRememberedSecretKey } from '~/hook/use-remembered-secret-key';
import { useSubmit } from '~/hook/use-submit';
import { recover } from '~/lib/account';
import { serverMessage } from '~/lib/api';
import { path } from '~/router';

const NEEDS_SECRET_KEY =
  'A recovery code needs your Secret Key. Without the Secret Key nothing can recover this library.';
const MISMATCH = "The new passwords don't match";

/**
 * Forgotten password (spec §9): one recovery code plus the Secret Key unwrap
 * the Library Key in this browser, which rewraps it under a new password.
 * The code is spent; the owner then signs in with the new password.
 */
export const RecoverPage = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const [code, setCode] = useState<string | undefined>();
  const [secretKey, setSecretKey] = useState<string | undefined>();
  // The Secret Key this browser remembers stands in for the field.
  const remembered = useRememberedSecretKey();
  const [newPassword, setNewPassword] = useState<string | undefined>();
  const [confirm, setConfirm] = useState<string | undefined>();
  const [mismatch, setMismatch] = useState(false);

  const key = remembered ?? secretKey;
  const incomplete = !code || !key || !newPassword || !confirm;

  const [submitAction, isPending] = useSubmit(async () => {
    if ((newPassword ?? '') !== (confirm ?? '')) {
      setMismatch(true);
      return;
    }
    if (incomplete) return;
    const result = await recover({ code, secretKey: key, newPassword });
    if (result.ok) {
      toast('Password set — sign in with it now', 'success');
      void navigate(path.login());
      return;
    }
    switch (result.status) {
      case 400:
        toast(
          result.error === 'Invalid recovery code'
            ? "That doesn't look like a recovery code"
            : "That doesn't look like a Secret Key",
          'error'
        );
        break;
      case 401:
      case 404:
        toast('That code or Secret Key is wrong', 'error');
        break;
      case 429:
        toast(
          serverMessage(result) ?? 'Too many attempts — please wait a moment and try again',
          'error'
        );
        break;
      default:
        toast(result.error, 'error');
    }
  });

  return (
    <SignInBackground>
      <Page type="form">
        <ScribeLogo />
        <Card title="Forgot password">
          <form onSubmit={submitAction}>
            <Space direction="vertical" gap="xxl">
              <Text tone="secondary">{NEEDS_SECRET_KEY}</Text>
              <Space direction="vertical" gap="md">
                <TextInput
                  placeholder="Recovery code"
                  name="recoveryCode"
                  autoCapitalize="characters"
                  autoComplete="off"
                  onChange={setCode}
                  value={code}
                />
                {remembered === null && (
                  <TextInput
                    placeholder="Secret Key"
                    name="secretKey"
                    autoCapitalize="characters"
                    autoComplete="off"
                    onChange={setSecretKey}
                    value={secretKey}
                  />
                )}
                <TextInput
                  placeholder="New password"
                  name="newPassword"
                  autoComplete="new-password"
                  password
                  onChange={(next) => {
                    setNewPassword(next);
                    setMismatch(false);
                  }}
                  value={newPassword}
                />
                <TextInput
                  placeholder="Confirm new password"
                  name="confirmPassword"
                  autoComplete="new-password"
                  password
                  onChange={(next) => {
                    setConfirm(next);
                    setMismatch(false);
                  }}
                  value={confirm}
                />
                <ErrorMessage>{mismatch && MISMATCH}</ErrorMessage>
              </Space>
              <Button submit disabled={incomplete} loading={isPending} type="primary">
                Set new password
              </Button>
            </Space>
          </form>
        </Card>
        <Button to={path.login()}>Back to sign in</Button>
      </Page>
    </SignInBackground>
  );
};
