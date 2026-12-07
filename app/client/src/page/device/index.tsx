import { EmptyState, Heading, Page, Space, Spinner, Text } from '@korzun/design/component';
import { Button, ConfirmModal } from '@korzun/design/control';
import { useToast } from '@korzun/design/toast';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router';

import { DeviceCard, DeviceEntryRow, ListEnd, UnlockCard } from '~/component';
import { RenameDeviceModal, RevokedInfoModal } from '~/control';
import { useLoaded } from '~/hook/use-loaded';
import { usePagedList, type ListPage } from '~/hook/use-paged-list';
import { loadDevices, renameDevice, revokeDevice } from '~/lib/dashboard';
import {
  foldActivity,
  loadDeviceActivity,
  type DeviceChange,
  type DeviceJob,
} from '~/lib/device-activity';
import { loadMeetingTitles } from '~/lib/library';
import type { UnlockedLibrary } from '~/lib/library-unlock';
import { recallSecretKey } from '~/lib/secret-key-store';
import { bySession, sessionHeading } from '~/lib/sessions';
import { useLibraryKey } from '~/provider/library-key';
import { path } from '~/router';

import { useStyle } from './style';

/** One page of change rows; the jobs ride along on the first. */
type Rows = { change?: DeviceChange; job?: DeviceJob };

type ActivityLogProps = { library: UnlockedLibrary; deviceId: string };

/**
 * A Mac's writes, newest first, folded into entries under a heading per
 * session, with the meetings named from their manifests. Older pages load as
 * the end of the list scrolls near.
 */
const ActivityLog = ({ library, deviceId }: ActivityLogProps) => {
  const styles = useStyle();
  // One clock for the headings, read once: "Today" stays today while the page is open.
  const [now] = useState(() => new Date());
  const [titles, setTitles] = useState<Map<string, string> | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadMeetingTitles(library).then((loaded) => {
      if (!cancelled) setTitles(loaded ?? new Map());
    });
    return () => {
      cancelled = true;
    };
  }, [library]);

  const fetchPage = useCallback(
    async (before: number | null): Promise<ListPage<Rows, number> | null> => {
      const res = await loadDeviceActivity(deviceId, before);
      if (!res.ok) return null;
      return {
        items: [
          ...res.body.changes.map((change) => ({ change })),
          ...res.body.jobs.map((job) => ({ job })),
        ],
        next: res.body.nextCursor,
      };
    },
    [deviceId]
  );
  const log = usePagedList(fetchPage);
  const entries = useMemo(
    () =>
      foldActivity(
        log.items.flatMap((r) => (r.change ? [r.change] : [])),
        log.items.flatMap((r) => (r.job ? [r.job] : []))
      ),
    [log.items]
  );

  if (entries.length === 0) {
    if (log.loading) {
      return (
        <Space justify="center">
          <Spinner />
        </Space>
      );
    }
    if (log.failed) return <EmptyState title="Couldn't load the activity" danger />;
    return <EmptyState title="No activity in the last 90 days." />;
  }

  const titleOf = (id: string | null) => (id === null ? null : (titles?.get(id) ?? null));
  return (
    <>
      {bySession(entries, (entry) => entry.key).map((session) => (
        <Space key={session.key} direction="vertical" gap="sm">
          <Heading level={2} size="sm" className={styles.session}>
            {sessionHeading(session, now)}
          </Heading>
          {session.items.map((entry) => (
            <DeviceEntryRow key={entry.key} entry={entry} title={titleOf(entry.meetingId)} />
          ))}
        </Space>
      ))}
      <ListEnd
        hasMore={log.next !== null}
        loading={log.loading}
        failed={log.failed}
        onLoadMore={log.loadMore}
        what="older activity"
      />
    </>
  );
};

/**
 * One Mac (device activity design §3): its card, then what it wrote to the
 * library in the last 90 days. Meeting titles need the library unlocked, so
 * the log does too, as on the meeting pages.
 */
export const DevicePage = () => {
  const { id = '' } = useParams();
  const toast = useToast();
  const { state } = useLibraryKey();
  const [devices, refresh] = useLoaded(loadDevices, "Couldn't load the Mac");
  const [revoking, setRevoking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const device = devices.value?.devices.find((d) => d.id === id);

  const revoke = async () => {
    setBusy(true);
    const result = await revokeDevice(id);
    if (!result.ok) toast("Couldn't revoke the Mac", 'error');
    await refresh();
    setBusy(false);
    setRevoking(false);
  };

  const rename = async (name: string) => {
    const result = await renameDevice(id, name);
    if (!result.ok) {
      toast(
        result.status === 409 ? 'That Mac has been revoked' : "Couldn't rename the Mac",
        'error'
      );
      return false;
    }
    await refresh();
    return true;
  };

  return (
    <Page
      documentTitle={device?.name ?? 'Mac'}
      back={path.devices()}
      backLabel="Devices"
      headerActions={
        device === undefined
          ? undefined
          : device.revokedAt === null
            ? [
                { label: 'Revoke', danger: true, primary: true, onClick: () => setRevoking(true) },
                { label: 'Rename', onClick: () => setRenaming(true) },
              ]
            : [
                {
                  label: 'Revoked',
                  warning: true,
                  primary: true,
                  onClick: () => setExplaining(true),
                },
              ]
      }
      bottomNav
    >
      {devices.value === undefined ? (
        devices.failed ? (
          <EmptyState title="Couldn't load" danger />
        ) : (
          <Space justify="center">
            <Spinner />
          </Space>
        )
      ) : device === undefined ? (
        <EmptyState title="Mac not found">
          <Space direction="vertical" gap="md" align="center">
            <Text tone="muted">It may have been revoked more than 90 days ago.</Text>
            <Button to={path.devices()}>All devices</Button>
          </Space>
        </EmptyState>
      ) : (
        <>
          <DeviceCard
            device={device}
            now={devices.loadedAt}
            onRevokedInfo={() => setExplaining(true)}
          />
          {state.status === 'checking' && (
            <Space justify="center">
              <Spinner />
            </Space>
          )}
          {state.status === 'locked' && (
            <UnlockCard remembered={recallSecretKey()} reason={state.reason} />
          )}
          {state.status === 'unlocked' && <ActivityLog library={state.library} deviceId={id} />}
        </>
      )}
      <RevokedInfoModal
        open={explaining && device !== undefined}
        onClose={() => setExplaining(false)}
      >
        {device?.name} can no longer sync: its access was revoked. Its meetings stay in the library,
        and its activity stays here for 90 days. To use it again, enrol it again from Scribe on that
        Mac.
      </RevokedInfoModal>
      <RenameDeviceModal
        open={renaming && device !== undefined}
        name={device?.name ?? ''}
        onClose={() => setRenaming(false)}
        onRename={rename}
      />
      <ConfirmModal
        isOpen={revoking && device !== undefined}
        title="Revoke Mac"
        confirmText="Revoke"
        danger
        loading={busy}
        onConfirm={() => void revoke()}
        onCancel={() => setRevoking(false)}
      >
        Revoke {device?.name}? It can no longer sync with the vault. Its meetings stay in the
        library.
      </ConfirmModal>
    </Page>
  );
};
