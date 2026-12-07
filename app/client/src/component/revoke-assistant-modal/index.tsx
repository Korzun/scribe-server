import { ConfirmModal } from '@korzun/design/control';
import { useState } from 'react';

import type { Assistant } from '~/lib/activity';

export type RevokeAssistantModalProps = {
  /** The assistant to confirm, or null when closed. */
  assistant: Assistant | null;
  /** Resolves when the request finished, whether or not it succeeded. */
  onConfirm: (grantId: string) => Promise<void>;
  onClose: () => void;
};

/**
 * The confirmation for Revoke, which deletes the grant and every token at
 * once. Its log stays (assistant activity design), so the dialog says so.
 */
export const RevokeAssistantModal = ({
  assistant,
  onConfirm,
  onClose,
}: RevokeAssistantModalProps) => {
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    if (assistant?.grantId == null) return;
    setBusy(true);
    await onConfirm(assistant.grantId);
    setBusy(false);
    onClose();
  };
  return (
    <ConfirmModal
      isOpen={assistant !== null}
      title="Revoke assistant"
      confirmText="Revoke"
      danger
      loading={busy}
      onCancel={onClose}
      onConfirm={() => void confirm()}
    >
      Revoke {assistant?.clientName}? It can no longer read your meetings. Its tokens stop working
      now. Its activity stays here for 90 days.
    </ConfirmModal>
  );
};
