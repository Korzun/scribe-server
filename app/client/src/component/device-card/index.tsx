import { Card, Chip, Divider, Heading, MetaLine, Space, Text } from '@korzun/design/component';

import type { Device } from '~/lib/dashboard';
import { formatRelative } from '~/lib/format';

import { useStyle } from './style';

export type DeviceCardProps = {
  device: Device;
  now: number;
  /** Opens the explanation of Revoked, from the chip a revoked one shows on phones. */
  onRevokedInfo?: () => void;
};

const changes = (n: number) => (n === 1 ? '1 change' : `${n} changes`);

/**
 * One Mac as a card, laid out like an assistant's: its name, a divider, then
 * when it enrolled and was last seen, how much it wrote this week and over the
 * last 90 days, and when it was revoked. The header of a Mac's page, whose
 * actions say when it is revoked.
 */
export const DeviceCard = ({ device, now, onRevokedInfo }: DeviceCardProps) => {
  const styles = useStyle();
  const items = [
    `Enrolled ${new Date(device.createdAt).toLocaleDateString()}`,
    `Last seen ${formatRelative(device.lastSeenAt, now)}`,
    device.revokedAt === null && `${changes(device.changesThisWeek)} this week`,
    `${changes(device.changesIn90Days)} in the last 90 days`,
    device.revokedAt !== null && `Revoked ${new Date(device.revokedAt).toLocaleDateString()}`,
  ];
  return (
    <Card>
      <Space direction="vertical" gap="xxl">
        <Space justify="between" align="center" gap="sm">
          <Heading level={1} size="xl" weight="bold" breakWords>
            {device.name}
          </Heading>
          {device.revokedAt !== null && (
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
