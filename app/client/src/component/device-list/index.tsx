import { EmptyState } from '@korzun/design/component';
import { ConfirmModal } from '@korzun/design/control';
import { useState } from 'react';

import type { Device } from '~/lib/dashboard';

import { DeviceCard } from '../device-card';

export type DeviceListProps = {
  /** Undefined while loading. */
  devices?: Device[];
  failed?: boolean;
  now: number;
  onRename: (id: string, name: string) => Promise<boolean>;
  /** Resolves when the revoke request finished (successfully or not). */
  onRevoke: (id: string) => Promise<void>;
};

export const DeviceList = ({
  devices,
  failed = false,
  now,
  onRename,
  onRevoke,
}: DeviceListProps) => {
  const [revoking, setRevoking] = useState<Device | null>(null);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    if (!revoking) return;
    setBusy(true);
    await onRevoke(revoking.id);
    setBusy(false);
    setRevoking(null);
  };

  return (
    <>
      {failed ? (
        <EmptyState title="Couldn't load" danger />
      ) : !devices ? (
        <EmptyState title="Loading…" />
      ) : devices.length === 0 ? (
        <EmptyState title="No Macs enrolled yet." />
      ) : (
        <>
          {devices.map((device) => (
            <DeviceCard
              key={device.id}
              device={device}
              now={now}
              onRename={onRename}
              onRevoke={setRevoking}
            />
          ))}
        </>
      )}
      <ConfirmModal
        isOpen={revoking !== null}
        title="Revoke Mac"
        confirmText="Revoke"
        danger
        loading={busy}
        onCancel={() => setRevoking(null)}
        onConfirm={() => void confirm()}
      >
        Revoke {revoking?.name}? That Mac can no longer reach the vault. Anything it already holds
        stays readable to it.
      </ConfirmModal>
    </>
  );
};
