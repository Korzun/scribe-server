import { CardRow, Chip, MetaLine, Space, Text } from '@korzun/design/component';
import { TextLink } from '@korzun/design/control';

import type { Assistant } from '~/lib/activity';
import { formatRelative } from '~/lib/format';
import { path } from '~/router';

export type AssistantRowProps = {
  assistant: Assistant;
  now: number;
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
 * One assistant in the list, as a link row to its page: the name, then when
 * it connected, was last used and how busy it was this week, or, once
 * revoked, a Revoked chip and its last call; and its website, which keeps its own click.
 */
export const AssistantRow = ({ assistant, now }: AssistantRowProps) => {
  const site = assistant.clientUri !== null && (
    <TextLink key="site" href={assistant.clientUri} external>
      {host(assistant.clientUri)}
    </TextLink>
  );
  const items =
    assistant.grantId !== null
      ? [
          `Last used ${formatRelative(assistant.lastUsedAt, now)}`,
          `${calls(assistant.callsThisWeek)} this week`,
          assistant.connectedAt !== null &&
            `connected ${new Date(assistant.connectedAt).toLocaleDateString()}`,
          site,
        ]
      : [`Last call ${formatRelative(assistant.lastCallAt, now)}`, site];
  return (
    <CardRow
      size="large"
      to={path.assistant(assistant.clientId)}
      linkLabel={`Open ${assistant.clientName}`}
    >
      <Space direction="vertical" gap="xs">
        <Space justify="between" align="center" gap="sm">
          <Text weight="medium" truncate>
            {assistant.clientName}
          </Text>
          {assistant.grantId === null && (
            <Chip tone="warning" size="sm">
              Revoked
            </Chip>
          )}
        </Space>
        <Text size="sm" tone="muted">
          <MetaLine separator="·" items={items} />
        </Text>
      </Space>
    </CardRow>
  );
};
