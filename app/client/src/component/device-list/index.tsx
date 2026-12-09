import { EmptyState, Space } from '@korzun/design/component';

import type { Device } from '~/lib/dashboard';

import { DeviceRow } from '../device-row';
import { LoadingState } from '../loading-state';

export type DeviceListProps = {
  /** Undefined while loading. */
  devices?: Device[];
  failed?: boolean;
  now: number;
};

/** Active Macs first, most recently seen first; revoked ones after, most recent first. */
const ordered = (devices: Device[]) => {
  const seen = (d: Device) => d.lastSeenAt ?? d.createdAt;
  const active = devices.filter((d) => d.revokedAt === null).sort((a, b) => seen(b) - seen(a));
  const revoked = devices
    .filter((d) => d.revokedAt !== null)
    .sort((a, b) => (b.revokedAt ?? 0) - (a.revokedAt ?? 0));
  return [...active, ...revoked];
};

/** The enrolled Macs, as link rows on the page, one list. */
export const DeviceList = ({ devices, failed = false, now }: DeviceListProps) => {
  if (failed) return <EmptyState title="Couldn't load" danger />;
  if (!devices) return <LoadingState />;
  if (devices.length === 0) return <EmptyState title="No Macs enrolled yet." />;
  return (
    <Space direction="vertical" gap="sm">
      {ordered(devices).map((device) => (
        <DeviceRow key={device.id} device={device} now={now} />
      ))}
    </Space>
  );
};
