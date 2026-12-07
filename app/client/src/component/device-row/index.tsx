import { CardRow, Chip, MetaLine, Space, Text } from '@korzun/design/component';

import type { Device } from '~/lib/dashboard';
import { formatRelative } from '~/lib/format';
import { path } from '~/router';

export type DeviceRowProps = {
  device: Device;
  now: number;
};

const changes = (n: number) => (n === 1 ? '1 change' : `${n} changes`);

/**
 * One Mac in the list, as a link row to its page: the name, then when it was
 * last seen, how much it wrote this week and when it enrolled, or, once
 * revoked, a Revoked chip and when.
 */
export const DeviceRow = ({ device, now }: DeviceRowProps) => {
  const seen = `Last seen ${formatRelative(device.lastSeenAt, now)}`;
  const items =
    device.revokedAt === null
      ? [
          seen,
          `${changes(device.changesThisWeek)} this week`,
          `enrolled ${new Date(device.createdAt).toLocaleDateString()}`,
        ]
      : [seen, `revoked ${new Date(device.revokedAt).toLocaleDateString()}`];
  return (
    <CardRow size="large" to={path.device(device.id)} linkLabel={`Open ${device.name}`}>
      <Space direction="vertical" gap="xs">
        <Space justify="between" align="center" gap="sm">
          <Text weight="medium" truncate>
            {device.name}
          </Text>
          {device.revokedAt !== null && (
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
