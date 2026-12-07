import { Card, Chip, Divider, Heading, MetaLine, Space, Text } from '@korzun/design/component';
import { TextLink } from '@korzun/design/control';

import type { Assistant } from '~/lib/activity';
import { formatRelative } from '~/lib/format';

import { useStyle } from './style';

export type AssistantCardProps = {
  assistant: Assistant;
  now: number;
  /** Opens the explanation of Revoked, from the chip a revoked one shows on phones. */
  onRevokedInfo?: () => void;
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
 * One assistant as a card, laid out like Bookplate's book card: its name, a
 * divider, then when it connected, was last used and how busy it was this
 * week, or, once revoked, its last call; its calls in the last 90 days; the
 * name it registered with, once renamed; and its website when it gave one.
 * The header of an assistant's page, whose actions say when it is revoked.
 */
export const AssistantCard = ({ assistant, now, onRevokedInfo }: AssistantCardProps) => {
  const styles = useStyle();
  const site = assistant.clientUri !== null && (
    <TextLink key="site" href={assistant.clientUri} external>
      {host(assistant.clientUri)}
    </TextLink>
  );
  const renamed =
    assistant.clientName !== assistant.registeredName &&
    `Registered as ${assistant.registeredName}`;
  const items =
    assistant.grantId !== null
      ? [
          assistant.connectedAt !== null &&
            `Connected ${new Date(assistant.connectedAt).toLocaleDateString()}`,
          `Last used ${formatRelative(assistant.lastUsedAt, now)}`,
          `${calls(assistant.callsThisWeek)} this week`,
          `${calls(assistant.callCount)} in the last 90 days`,
          renamed,
          site,
        ]
      : [
          `Last call ${formatRelative(assistant.lastCallAt, now)}`,
          `${calls(assistant.callCount)} in the last 90 days`,
          renamed,
          site,
        ];
  return (
    <Card>
      <Space direction="vertical" gap="xxl">
        <Space justify="between" align="center" gap="sm">
          <Heading level={1} size="xl" weight="bold" breakWords>
            {assistant.clientName}
          </Heading>
          {assistant.grantId === null && (
            // On a wide screen the page's Revoked action says this; on a phone that
            // action is in the menu, so the card shows it.
            <span className={styles.phoneOnly}>
              <Chip tone="warning" {...(onRevokedInfo ? { onClick: onRevokedInfo } : {})}>
                Revoked
              </Chip>
            </span>
          )}
        </Space>
        <Space direction="vertical" gap="xl">
          <Divider bleed={false} compact />
          <Text size="sm">
            <MetaLine separator="·" items={items} />
          </Text>
        </Space>
      </Space>
    </Card>
  );
};
