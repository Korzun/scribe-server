import { Space, Text } from '@korzun/design/component';
import { Button, Modal, TextInput } from '@korzun/design/control';
import { useOpenKey } from '@korzun/design/hooks';
import { useToast } from '@korzun/design/toast';
import { useId, useState } from 'react';

import { useSubmit } from '~/hook/use-submit';
import { regenerateRecoveryCodes } from '~/lib/account';
import { keyFailure } from '~/lib/key-failure';

export type RegenerateCodesModalProps = {
  open: boolean;
  /** The Secret Key this browser remembers; null asks for it in the form. */
  remembered: CryptoKey | null;
  /** Closes it; only offered while the password step runs nothing, or once the codes are saved. */
  onClose: () => void;
  /** New codes were made: the old ones no longer work. */
  onRegenerated: () => void;
};

export const EXPLAIN = 'Regenerating recovery codes replaces all ten old ones.';
export const WARNING = 'Your old codes no longer work. Each code needs your Secret Key.';
export const SAVE_FIRST = 'Copy or download the codes to close this.';
const FILE_NAME = 'scribe-recovery-codes.txt';

const fileText = (codes: string[]) =>
  `Scribe recovery codes\n\n${codes.join('\n')}\n\n${WARNING}\nEach code works once.\n`;

/**
 * Regenerates the recovery codes in one dialog: first the password (and the
 * Secret Key when this browser does not remember it), then the ten new codes,
 * the one time they exist outside the owner's keeping. Once codes are shown
 * the dialog cannot be closed (no Escape, backdrop or Done) until they are
 * copied or downloaded.
 */
export const RegenerateCodesModal = (props: RegenerateCodesModalProps) => {
  // Every open starts again at the password step, with empty fields.
  const key = useOpenKey(props.open);
  return <RegenerateCodesDialog key={key} {...props} />;
};

const RegenerateCodesDialog = ({
  open,
  remembered,
  onClose,
  onRegenerated,
}: RegenerateCodesModalProps) => {
  const formId = useId();
  const toast = useToast();
  const [password, setPassword] = useState<string | undefined>();
  const [secretKey, setSecretKey] = useState<string | undefined>();
  const [codes, setCodes] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);

  const incomplete = !password || (remembered === null && !secretKey);

  const [submit, pending] = useSubmit(async () => {
    if (incomplete) return;
    const result = await regenerateRecoveryCodes({
      password,
      secretKey: remembered ?? secretKey ?? '',
    });
    if (!result.ok) {
      toast(keyFailure(result), 'error');
      return;
    }
    setPassword(undefined);
    setSecretKey(undefined);
    setCodes(result.body);
    onRegenerated();
  });

  const copy = async () => {
    if (!codes) return;
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      setSaved(true);
      toast('Codes copied', 'success');
    } catch {
      toast("Couldn't copy — download the codes instead", 'error');
    }
  };

  const download = () => {
    if (!codes) return;
    const url = URL.createObjectURL(new Blob([fileText(codes)], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = FILE_NAME;
    link.click();
    URL.revokeObjectURL(url);
    setSaved(true);
  };

  if (codes !== null) {
    return (
      <Modal
        open={open}
        onClose={onClose}
        canDismiss={saved}
        // The codes leave the page as the dialog closes, not at the next open.
        keepMounted={false}
        title="Your new recovery codes"
        footer={
          <Button type="primary" disabled={!saved} onClick={onClose}>
            Done
          </Button>
        }
      >
        <Space direction="vertical" gap="lg">
          <Text>{WARNING}</Text>
          <Space as="ul" direction="vertical" gap="xs">
            {codes.map((code) => (
              <li key={code}>
                <Text mono tone="primary">
                  {code}
                </Text>
              </li>
            ))}
          </Space>
          <Space>
            <Button onClick={() => void copy()}>Copy</Button>
            <Button onClick={download}>Download .txt</Button>
          </Space>
          {!saved && <Text tone="muted">{SAVE_FIRST}</Text>}
        </Space>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      canDismiss={!pending}
      title="Regenerate recovery codes"
      footer={
        <>
          <Button type="text" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="primary"
            danger
            submit
            form={formId}
            loading={pending}
            disabled={incomplete}
          >
            Regenerate
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit}>
        <Space direction="vertical" gap="xxl">
          <Text tone="secondary">{EXPLAIN}</Text>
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
    </Modal>
  );
};
