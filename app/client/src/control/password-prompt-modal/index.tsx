import { ErrorMessage, Space } from '@korzun/design/component';
import { ConfirmModal, TextInput } from '@korzun/design/control';
import { useOpenKey } from '@korzun/design/hooks';
import { useState } from 'react';

export type PasswordPromptValues = {
  password: string;
  /** Empty unless `askNewPassword`. */
  newPassword: string;
  /** Empty unless `askSecretKey`. */
  secretKey: string;
};

type PasswordPromptModalProps = {
  isOpen: boolean;
  title: string;
  confirmText: string;
  /** Also ask for a new password, typed twice; a mismatch is refused inline. */
  askNewPassword?: boolean;
  /** Also ask for the Secret Key (when this browser does not remember one). */
  askSecretKey?: boolean;
  loading?: boolean;
  onCancel: () => void;
  onSubmit: (values: PasswordPromptValues) => void;
};

const MISMATCH = "The new passwords don't match";

/**
 * Asks for the owner's password before a key operation: the browser needs it
 * to derive the key that unwraps the Library Key. The fields start empty every
 * time the modal opens, so nothing typed lingers between prompts.
 */
export const PasswordPromptModal = (props: PasswordPromptModalProps) => {
  // A fresh dialog, and so fresh fields, on every open.
  const key = useOpenKey(props.isOpen);
  return <PasswordPromptDialog key={key} {...props} />;
};

const PasswordPromptDialog = ({
  isOpen,
  title,
  confirmText,
  askNewPassword = false,
  askSecretKey = false,
  loading = false,
  onCancel,
  onSubmit,
}: PasswordPromptModalProps) => {
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [secretKey, setSecretKey] = useState('');
  const [mismatch, setMismatch] = useState(false);

  const incomplete =
    password === '' ||
    (askNewPassword && (newPassword === '' || confirm === '')) ||
    (askSecretKey && secretKey === '');

  const submit = () => {
    if (incomplete || loading) return;
    if (askNewPassword && newPassword !== confirm) {
      setMismatch(true);
      return;
    }
    onSubmit({ password, newPassword, secretKey });
  };

  return (
    <ConfirmModal
      isOpen={isOpen}
      title={title}
      confirmText={confirmText}
      confirmDisabled={incomplete}
      loading={loading}
      form
      onCancel={onCancel}
      onConfirm={submit}
    >
      <Space direction="vertical" gap="md">
        <TextInput
          name="password"
          placeholder={askNewPassword ? 'Current password' : 'Password'}
          autoComplete="current-password"
          password
          value={password}
          onChange={(next) => setPassword(next ?? '')}
        />
        {askSecretKey && (
          <TextInput
            name="secretKey"
            placeholder="Secret Key"
            autoCapitalize="characters"
            autoComplete="off"
            value={secretKey}
            onChange={(next) => setSecretKey(next ?? '')}
          />
        )}
        {askNewPassword && (
          <>
            <TextInput
              name="newPassword"
              placeholder="New password"
              autoComplete="new-password"
              password
              value={newPassword}
              onChange={(next) => {
                setNewPassword(next ?? '');
                setMismatch(false);
              }}
            />
            <TextInput
              name="confirmPassword"
              placeholder="Confirm new password"
              autoComplete="new-password"
              password
              value={confirm}
              onChange={(next) => {
                setConfirm(next ?? '');
                setMismatch(false);
              }}
            />
          </>
        )}
        <ErrorMessage>{mismatch && MISMATCH}</ErrorMessage>
      </Space>
    </ConfirmModal>
  );
};
