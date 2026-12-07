import { Card, MetaLine, Text } from '@korzun/design/component';
import { Button, TextLink } from '@korzun/design/control';

import type { Assistant } from '~/lib/activity';
import { formatRelative } from '~/lib/format';
import { path } from '~/router';

export type AssistantCardProps = {
  assistant: Assistant;
  now: number;
  /** Disconnect in the header; left out for a disconnected assistant. */
  onDisconnect?: (assistant: Assistant) => void;
  /** Activity in the header, to its page; off on that page itself. */
  showActivity?: boolean;
};

/** A website's host, for a short link label; the address itself when it does not parse. */
const host = (uri: string) => {
  try {
    return new URL(uri).host;
  } catch {
    return uri;
  }
};

const calls = (n: number) => (n === 1 ? '1 call' : `${n} calls`);

/**
 * One assistant as a card: its name as the title; when it connected, was last
 * used and how busy it was this week, or, once disconnected, its last call;
 * its website when it gave one; and Activity and Disconnect in the header.
 */
export const AssistantCard = ({
  assistant,
  now,
  onDisconnect,
  showActivity = true,
}: AssistantCardProps) => {
  const connected = assistant.grantId !== null;
  const site = assistant.clientUri !== null && (
    <TextLink key="site" href={assistant.clientUri} external>
      {host(assistant.clientUri)}
    </TextLink>
  );
  const items = connected
    ? [
        assistant.connectedAt !== null &&
          `Connected ${new Date(assistant.connectedAt).toLocaleDateString()}`,
        `Last used ${formatRelative(assistant.lastUsedAt, now)}`,
        `${calls(assistant.callsThisWeek)} this week`,
        site,
      ]
    : ['Disconnected', `Last call ${formatRelative(assistant.lastCallAt, now)}`, site];
  return (
    <Card
      title={assistant.clientName}
      headerAction={[
        showActivity && (
          <Button
            key="activity"
            type="link"
            to={path.assistant(assistant.clientId)}
            ariaLabel={`Activity of ${assistant.clientName}`}
          >
            Activity
          </Button>
        ),
        connected && onDisconnect !== undefined && (
          <Button
            key="disconnect"
            type="link"
            danger
            ariaLabel={`Disconnect ${assistant.clientName}`}
            onClick={() => onDisconnect(assistant)}
          >
            Disconnect
          </Button>
        ),
      ].filter(Boolean)}
    >
      <Text size="sm" tone="faint">
        <MetaLine separator="·" items={items} />
      </Text>
    </Card>
  );
};
