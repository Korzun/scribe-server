import { Card, EmptyState, Space, Text } from '@korzun/design/component';
import { Button, ConfirmModal } from '@korzun/design/control';
import { useState } from 'react';

import type { Storage } from '~/lib/dashboard';
import { formatBytes } from '~/lib/format';

import { Stat } from '../stat';

export type StorageCardProps = {
  /** Undefined while loading. */
  storage?: Storage;
  failed?: boolean;
  /** Resolves when the purge request finished (successfully or not). */
  onPurge: () => Promise<void>;
};

export const StorageCard = ({ storage, failed = false, onPurge }: StorageCardProps) => {
  const [confirming, setConfirming] = useState(false);
  const [purging, setPurging] = useState(false);

  const deleted = storage?.deletedMeetingCount ?? 0;

  const confirm = async () => {
    setPurging(true);
    await onPurge();
    setPurging(false);
    setConfirming(false);
  };

  return (
    <Card title="Storage">
      {failed ? (
        <EmptyState title="Couldn't load" danger />
      ) : !storage ? (
        <EmptyState title="Loading…" />
      ) : (
        <Space direction="vertical" gap="md">
          <Stat label="Stored data" value={formatBytes(storage.blobBytes)} />
          <Stat label="Files" value={storage.blobCount} />
          <Stat label="Meetings" value={storage.meetingCount} />
          <Space justify="between">
            <Text tone="muted">Deleted, awaiting purge</Text>
            <Space gap="lg">
              <Text>{deleted}</Text>
              <Button disabled={deleted === 0} onClick={() => setConfirming(true)}>
                Empty now
              </Button>
            </Space>
          </Space>
        </Space>
      )}
      <ConfirmModal
        isOpen={confirming}
        title="Empty now"
        confirmText="Empty now"
        danger
        loading={purging}
        onCancel={() => setConfirming(false)}
        onConfirm={() => void confirm()}
      >
        Remove the files of {deleted} deleted {deleted === 1 ? 'meeting' : 'meetings'} now? They are
        already gone from every Mac.
      </ConfirmModal>
    </Card>
  );
};
