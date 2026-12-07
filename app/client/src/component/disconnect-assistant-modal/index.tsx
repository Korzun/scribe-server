import { ConfirmModal } from '@korzun/design/control';
import { useState } from 'react';

import type { Assistant } from '~/lib/activity';

export type DisconnectAssistantModalProps = {
  /** The assistant to confirm, or null when closed. */
  assistant: Assistant | null;
  /** Resolves when the request finished, whether or not it succeeded. */
  onConfirm: (grantId: string) => Promise<void>;
  onClose: () => void;
};

/**
 * The confirmation for Disconnect, which deletes the grant and every token at
 * once. Its log stays (assistant activity design), so the dialog says so.
 */
export const DisconnectAssistantModal = ({
  assistant,
  onConfirm,
  onClose,
}: DisconnectAssistantModalProps) => {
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
      title="Disconnect assistant"
      confirmText="Disconnect"
      danger
      loading={busy}
      onCancel={onClose}
      onConfirm={() => void confirm()}
    >
      Disconnect {assistant?.clientName}? It can no longer read your meetings. Its tokens stop
      working now. Its activity stays here for 90 days.
    </ConfirmModal>
  );
};
