import { EmptyState, Heading } from '@korzun/design/component';
import { useState } from 'react';

import type { Assistant } from '~/lib/activity';

import { AssistantCard } from '../assistant-card';
import { DisconnectAssistantModal } from '../disconnect-assistant-modal';

export type AssistantListProps = {
  /** Undefined while loading. */
  assistants?: Assistant[];
  failed?: boolean;
  /** Whether `/mcp` is served; false explains an empty list. Undefined while the status loads. */
  mcpEnabled?: boolean;
  now: number;
  /** Resolves when the disconnect request finished (successfully or not). */
  onDisconnect: (grantId: string) => Promise<void>;
};

export const MCP_OFF_HINT = 'Set PUBLIC_URL to an https origin to turn the MCP endpoint on.';
export const MCP_ON_HINT =
  'Add this vault’s /mcp address as a connector in your assistant; you approve it here.';

/**
 * The AI assistants the owner has connected through MCP (spec §10), one card
 * each, then the disconnected ones whose activity is still kept.
 */
export const AssistantList = ({
  assistants,
  failed = false,
  mcpEnabled,
  now,
  onDisconnect,
}: AssistantListProps) => {
  const [disconnecting, setDisconnecting] = useState<Assistant | null>(null);
  const connected = assistants?.filter((a) => a.grantId !== null) ?? [];
  const disconnected = assistants?.filter((a) => a.grantId === null) ?? [];

  return (
    <>
      {failed ? (
        <EmptyState title="Couldn't load" danger />
      ) : !assistants ? (
        <EmptyState title="Loading…" />
      ) : (
        <>
          {connected.length === 0 ? (
            <EmptyState title="No assistants connected.">
              {mcpEnabled === false ? MCP_OFF_HINT : mcpEnabled === true ? MCP_ON_HINT : undefined}
            </EmptyState>
          ) : (
            connected.map((assistant) => (
              <AssistantCard
                key={assistant.clientId}
                assistant={assistant}
                now={now}
                onDisconnect={setDisconnecting}
              />
            ))
          )}
          {disconnected.length > 0 && (
            <>
              <Heading level={2} size="md">
                Disconnected
              </Heading>
              {disconnected.map((assistant) => (
                <AssistantCard key={assistant.clientId} assistant={assistant} now={now} />
              ))}
            </>
          )}
        </>
      )}
      <DisconnectAssistantModal
        assistant={disconnecting}
        onConfirm={onDisconnect}
        onClose={() => setDisconnecting(null)}
      />
    </>
  );
};
