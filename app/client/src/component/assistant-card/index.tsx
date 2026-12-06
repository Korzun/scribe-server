import { Card, MetaLine, Text } from '@korzun/design/component';
import { Button, TextLink } from '@korzun/design/control';

import type { Grant } from '~/lib/dashboard';
import { formatRelative } from '~/lib/format';

export type AssistantCardProps = {
  grant: Grant;
  now: number;
  onDisconnect: (grant: Grant) => void;
};

/** A website's host, for a short link label; the address itself when it does not parse. */
const host = (uri: string) => {
  try {
    return new URL(uri).host;
  } catch {
    return uri;
  }
};

/**
 * One connected assistant as a card: its name as the title, when it connected
 * and was last used, its website when it gave one, and Disconnect in the
 * header.
 */
export const AssistantCard = ({ grant, now, onDisconnect }: AssistantCardProps) => (
  <Card
    title={grant.clientName}
    headerAction={[
      <Button
        key="disconnect"
        type="link"
        danger
        ariaLabel={`Disconnect ${grant.clientName}`}
        onClick={() => onDisconnect(grant)}
      >
        Disconnect
      </Button>,
    ]}
  >
    <Text size="sm" tone="faint">
      <MetaLine
        separator="·"
        items={[
          `Connected ${new Date(grant.createdAt).toLocaleDateString()}`,
          `Last used ${formatRelative(grant.lastUsedAt, now)}`,
          grant.clientUri !== null && (
            <TextLink key="site" href={grant.clientUri} external>
              {host(grant.clientUri)}
            </TextLink>
          ),
        ]}
      />
    </Text>
  </Card>
);
