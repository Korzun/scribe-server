import { Card, MetaLine, Text } from '@korzun/design/component';
import { Button } from '@korzun/design/control';
import { useState } from 'react';

import { RenameDeviceModal } from '~/control';
import type { Device } from '~/lib/dashboard';
import { formatRelative } from '~/lib/format';

export type DeviceCardProps = {
  device: Device;
  now: number;
  /** Resolves true when the rename was saved. */
  onRename: (id: string, name: string) => Promise<boolean>;
  onRevoke: (device: Device) => void;
};

/**
 * One enrolled Mac as a card: its name as the title, when it enrolled and was
 * last seen, and Rename and Revoke in the header. A revoked Mac says so in its
 * subtitle and has no actions.
 */
export const DeviceCard = ({ device, now, onRename, onRevoke }: DeviceCardProps) => {
  const [renaming, setRenaming] = useState(false);
  const revoked = device.revokedAt !== null;

  return (
    <Card
      title={device.name}
      subTitle={revoked ? 'Revoked' : undefined}
      headerAction={
        revoked
          ? undefined
          : [
              <Button
                key="rename"
                type="link"
                ariaLabel={`Rename ${device.name}`}
                onClick={() => setRenaming(true)}
              >
                Rename
              </Button>,
              <Button
                key="revoke"
                type="link"
                danger
                ariaLabel={`Revoke ${device.name}`}
                onClick={() => onRevoke(device)}
              >
                Revoke
              </Button>,
            ]
      }
    >
      <Text size="sm" tone="faint">
        <MetaLine
          separator="·"
          items={[
            `Enrolled ${new Date(device.createdAt).toLocaleDateString()}`,
            revoked
              ? `Revoked ${new Date(device.revokedAt as number).toLocaleDateString()}`
              : `Last seen ${formatRelative(device.lastSeenAt, now)}`,
          ]}
        />
      </Text>
      <RenameDeviceModal
        // A Mac revoked while its dialog was open can no longer be renamed.
        open={renaming && !revoked}
        name={device.name}
        onClose={() => setRenaming(false)}
        onRename={(name) => onRename(device.id, name)}
      />
    </Card>
  );
};
