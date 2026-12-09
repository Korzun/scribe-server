import { Card, EmptyState, MetaLine, Space, Text } from '@korzun/design/component';
import { Button, ConfirmModal } from '@korzun/design/control';
import { useState } from 'react';

import type { Storage } from '~/lib/dashboard';
import { formatBytes } from '~/lib/format';

export type LibraryCardProps = {
  /** Undefined while loading. */
  storage?: Storage;
  failed?: boolean;
  /** Resolves when the purge request finished (successfully or not). */
  onPurge: () => Promise<void>;
};

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * What the vault holds for this library, in one line, and the deleted
 * meetings whose files are still waiting to be emptied, with Empty now in the
 * footer while there are any.
 */
export const LibraryCard = ({ storage, failed = false, onPurge }: LibraryCardProps) => {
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
    <Card
      title="Library"
      {...(deleted > 0
        ? {
            footer: (
              <Button danger onClick={() => setConfirming(true)}>
                Empty now
              </Button>
            ),
          }
        : {})}
    >
      {failed ? (
        <EmptyState title="Couldn't load" danger />
      ) : !storage ? (
        <EmptyState title="Loading…" />
      ) : (
        <Space direction="vertical" gap="sm">
          <Text size="sm">
            <MetaLine
              separator="·"
              items={[
                count(storage.meetingCount, 'meeting', 'meetings'),
                count(storage.blobCount, 'file', 'files'),
                `${formatBytes(storage.blobBytes)} stored`,
              ]}
            />
          </Text>
          {deleted > 0 && (
            <Text size="sm" tone="secondary">
              {count(deleted, 'deleted meeting is', 'deleted meetings are')} waiting to be emptied.
              The vault empties them seven days after they were deleted; Empty now does it straight
              away.
            </Text>
          )}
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
        Remove the files of {count(deleted, 'deleted meeting', 'deleted meetings')} now? They are
        already gone from every Mac.
      </ConfirmModal>
    </Card>
  );
};
