import { EmptyState, Space } from '@korzun/design/component';

import type { Assistant } from '~/lib/activity';

import { AssistantRow } from '../assistant-row';
import { LoadingState } from '../loading-state';

export type AssistantListProps = {
  /** Undefined while loading. */
  assistants?: Assistant[];
  failed?: boolean;
  /** Whether `/mcp` is served; false explains an empty list. Undefined while the status loads. */
  mcpEnabled?: boolean;
  now: number;
};

export const MCP_OFF_HINT = 'Set PUBLIC_URL to an https origin to turn the MCP endpoint on.';
export const MCP_ON_HINT =
  'Add this vault’s /mcp address as a connector in your assistant; you approve it here.';

/**
 * The AI assistants the owner has connected through MCP (spec §10), as one
 * list of link rows on the page, as Bookplate lists books: the connected ones
 * first, then the revoked ones whose activity is still kept, each marked
 * Revoked. Each row opens the assistant's page, where its activity and Revoke are.
 */
export const AssistantList = ({
  assistants,
  failed = false,
  mcpEnabled,
  now,
}: AssistantListProps) => {
  if (failed) return <EmptyState title="Couldn't load" danger />;
  if (!assistants) return <LoadingState />;
  const connected = assistants.filter((a) => a.grantId !== null);
  const revoked = assistants.filter((a) => a.grantId === null);
  return (
    <>
      {connected.length === 0 && (
        <EmptyState title="No assistants connected.">
          {mcpEnabled === false ? MCP_OFF_HINT : mcpEnabled === true ? MCP_ON_HINT : undefined}
        </EmptyState>
      )}
      {assistants.length > 0 && (
        <Space direction="vertical" gap="sm">
          {[...connected, ...revoked].map((assistant) => (
            <AssistantRow key={assistant.clientId} assistant={assistant} now={now} />
          ))}
        </Space>
      )}
    </>
  );
};
