import { Card, EmptyState, MetaLine, Text } from '@korzun/design/component';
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
 * What the vault holds for this library, in one line, ending with the deleted
 * meetings whose files are still waiting to be emptied, and Empty trash in the
 * header while there are any.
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
            headerAction: [
              <Button key="empty" type="link" danger onClick={() => setConfirming(true)}>
                Empty trash
              </Button>,
            ],
          }
        : {})}
    >
      {failed ? (
        <EmptyState title="Couldn't load" danger />
      ) : !storage ? (
        <EmptyState title="Loading…" />
      ) : (
        <Text size="sm">
          <MetaLine
            separator="·"
            items={[
              count(storage.meetingCount, 'meeting', 'meetings'),
              count(storage.blobCount, 'file', 'files'),
              `${formatBytes(storage.blobBytes)} stored`,
              ...(deleted > 0 ? [count(deleted, 'deleted meeting', 'deleted meetings')] : []),
            ]}
          />
        </Text>
      )}
      <ConfirmModal
        isOpen={confirming}
        title="Empty trash"
        confirmText="Empty trash"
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
