import { Card, Page, Space, Text } from '@korzun/design/component';
import { Button, ConfirmModal, TextInput } from '@korzun/design/control';
import { useToast } from '@korzun/design/toast';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { resetLibrary } from '~/lib/account';
import { forgetSecretKey } from '~/lib/secret-key-store';
import { path } from '~/router';

const NOTHING_CAN_BE_DONE =
  'Lost the Secret Key: nothing can be done. The vault holds only what your keys can open, and it cannot help without them. Deleting the library and starting over is the only path.';
const CONFIRM_WORD = 'DELETE';

/**
 * The keys-lost path (spec §9). Without the Secret Key the library is
 * unreadable to everyone, the vault included, so the only thing left is to
 * delete it and create a new one from Scribe. Proven by the setup code from
 * the add-on's Home Assistant configuration, and the word DELETE typed out.
 */
export const ResetPage = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const [setupCode, setSetupCode] = useState<string | undefined>();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // ConfirmModal's `confirmPhrase` keeps Confirm disabled until DELETE is typed.
  const remove = async () => {
    if (!setupCode) return;
    setDeleting(true);
    const result = await resetLibrary({ setupCode });
    setDeleting(false);
    if (!result.ok) {
      toast(result.status === 0 ? 'Network error — please try again' : result.error, 'error');
      return;
    }
    setConfirming(false);
    // The remembered Secret Key belonged to the deleted library.
    forgetSecretKey();
    toast('Library deleted', 'success');
    void navigate(path.login());
  };

  return (
    <Page type="form">
      <Card title="Lost everything">
        <Space direction="vertical" gap="lg">
          <Text tone="secondary">{NOTHING_CAN_BE_DONE}</Text>
          <Text size="sm" tone="muted">
            Enter the setup code from the add-on&apos;s configuration in Home Assistant.
          </Text>
          <TextInput
            placeholder="Setup code"
            name="setupCode"
            autoComplete="off"
            password
            onChange={setSetupCode}
            value={setupCode}
          />
          <Space justify="end">
            <Button danger disabled={!setupCode} onClick={() => setConfirming(true)}>
              Delete the library
            </Button>
          </Space>
        </Space>
      </Card>
      <Button to={path.login()}>Back to sign in</Button>
      <ConfirmModal
        isOpen={confirming}
        title="Delete the library"
        confirmText="Delete everything"
        confirmPhrase={CONFIRM_WORD}
        danger
        loading={deleting}
        onCancel={() => setConfirming(false)}
        onConfirm={() => void remove()}
      >
        Every meeting, file and device in this vault is deleted. This cannot be undone.
      </ConfirmModal>
    </Page>
  );
};
