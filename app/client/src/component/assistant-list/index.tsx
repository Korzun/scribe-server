import { EmptyState } from '@korzun/design/component';
import { ConfirmModal } from '@korzun/design/control';
import { useState } from 'react';

import type { Grant } from '~/lib/dashboard';

import { AssistantCard } from '../assistant-card';

export type AssistantListProps = {
  /** Undefined while loading. */
  grants?: Grant[];
  failed?: boolean;
  /** Whether `/mcp` is served; false explains an empty list. Undefined while the status loads. */
  mcpEnabled?: boolean;
  now: number;
  /** Resolves when the disconnect request finished (successfully or not). */
  onDisconnect: (id: string) => Promise<void>;
};

export const MCP_OFF_HINT = 'Set PUBLIC_URL to an https origin to turn the MCP endpoint on.';
export const MCP_ON_HINT =
  'Add this vault’s /mcp address as a connector in your assistant; you approve it here.';

/**
 * The AI assistants the owner has connected through MCP (spec §10), one
 * card each, and the confirmation for Disconnect, which deletes the grant and
 * every token at once.
 */
export const AssistantList = ({
  grants,
  failed = false,
  mcpEnabled,
  now,
  onDisconnect,
}: AssistantListProps) => {
  const [disconnecting, setDisconnecting] = useState<Grant | null>(null);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    if (!disconnecting) return;
    setBusy(true);
    await onDisconnect(disconnecting.id);
    setBusy(false);
    setDisconnecting(null);
  };

  return (
    <>
      {failed ? (
        <EmptyState title="Couldn't load" danger />
      ) : !grants ? (
        <EmptyState title="Loading…" />
      ) : grants.length === 0 ? (
        <EmptyState title="No assistants connected.">
          {mcpEnabled === false ? MCP_OFF_HINT : mcpEnabled === true ? MCP_ON_HINT : undefined}
        </EmptyState>
      ) : (
        <>
          {grants.map((grant) => (
            <AssistantCard key={grant.id} grant={grant} now={now} onDisconnect={setDisconnecting} />
          ))}
        </>
      )}
      <ConfirmModal
        isOpen={disconnecting !== null}
        title="Disconnect assistant"
        confirmText="Disconnect"
        danger
        loading={busy}
        onCancel={() => setDisconnecting(null)}
        onConfirm={() => void confirm()}
      >
        Disconnect {disconnecting?.clientName}? It can no longer read your meetings. Its tokens stop
        working now.
      </ConfirmModal>
    </>
  );
};
