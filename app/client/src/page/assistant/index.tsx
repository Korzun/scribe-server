import { EmptyState, Heading, Page, Space, Spinner, Text } from '@korzun/design/component';
import { Button } from '@korzun/design/control';
import { useToast } from '@korzun/design/toast';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router';

import { AssistantCard, CallRow, RevokeAssistantModal, UnlockCard } from '~/component';
import { RenameAssistantModal, RevokedInfoModal } from '~/control';
import { useLoaded } from '~/hook/use-loaded';
import {
  bySession,
  loadAssistants,
  loadCalls,
  renameAssistant,
  sessionHeading,
  type Assistant,
  type Call,
} from '~/lib/activity';
import { revokeGrant } from '~/lib/dashboard';
import type { UnlockedLibrary } from '~/lib/library-unlock';
import { recallSecretKey } from '~/lib/secret-key-store';
import { useLibraryKey } from '~/provider/library-key';
import { path } from '~/router';

import { useStyle } from './style';

type Log = {
  calls: Call[];
  /** Where the next, older page starts; null when there is none. */
  next: string | null;
  loading: boolean;
  failed: boolean;
};

type CallLogProps = { library: UnlockedLibrary; clientId: string };

/**
 * The calls, newest first, on the page under a heading per session. Older
 * pages load as the end of the list scrolls near, with a spinner while one
 * loads and Try again when one fails.
 */
const CallLog = ({ library, clientId }: CallLogProps) => {
  const styles = useStyle();
  const [log, setLog] = useState<Log>({ calls: [], next: null, loading: true, failed: false });
  // One clock for the headings, read once: "Today" stays today while the page is open.
  const [now] = useState(() => new Date());

  const loadPage = useCallback(
    async (before: string | null) => {
      setLog((prev) => ({ ...prev, loading: true, failed: false }));
      const res = await loadCalls(library, clientId, before);
      setLog((prev) =>
        res.ok
          ? {
              calls: before === null ? res.body.calls : [...prev.calls, ...res.body.calls],
              next: res.body.nextCursor,
              loading: false,
              failed: false,
            }
          : { ...prev, loading: false, failed: true }
      );
    },
    [library, clientId]
  );

  // The end of the list: when it comes within reach, the next older page loads.
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = sentinel.current;
    if (target === null || log.next === null || log.loading || log.failed) return;
    if (typeof IntersectionObserver === 'undefined') return;
    const next = log.next;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          void loadPage(next);
        }
      },
      { rootMargin: '400px' }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [log.next, log.loading, log.failed, loadPage]);

  useEffect(() => {
    let cancelled = false;
    void loadCalls(library, clientId, null).then((res) => {
      if (cancelled) return;
      setLog(
        res.ok
          ? { calls: res.body.calls, next: res.body.nextCursor, loading: false, failed: false }
          : { calls: [], next: null, loading: false, failed: true }
      );
    });
    return () => {
      cancelled = true;
    };
  }, [library, clientId]);

  if (log.calls.length === 0) {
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

  return (
    <>
      {bySession(log.calls).map((session) => (
        <Space key={session.key} direction="vertical" gap="sm">
          <Heading level={2} size="sm" className={styles.session}>
            {sessionHeading(session, now)}
          </Heading>
          {session.calls.map((call) => (
            <CallRow key={call.id} call={call} />
          ))}
        </Space>
      ))}
      {log.next !== null && (
        <div ref={sentinel}>
          <Space justify="center">
            {log.failed ? (
              <Space direction="vertical" align="center" gap="sm">
                <Text tone="danger">Couldn't load older activity</Text>
                <Button onClick={() => void loadPage(log.next)}>Try again</Button>
              </Space>
            ) : (
              log.loading && <Spinner label="Loading older activity" />
            )}
          </Space>
        </div>
      )}
    </>
  );
};

/**
 * One assistant's activity (assistant activity design §3): its card, then
 * every call it made in the last 90 days, each in plain words with what it
 * asked and got back. The details are sealed, so the log needs the library
 * unlocked, as the meeting pages do.
 */
export const AssistantPage = () => {
  const { clientId = '' } = useParams();
  const toast = useToast();
  const { state } = useLibraryKey();
  const [assistants, refresh] = useLoaded(loadAssistants, "Couldn't load the assistant");
  const [revoking, setRevoking] = useState<Assistant | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const assistant = assistants.value?.assistants.find((a) => a.clientId === clientId);

  const revoke = async (grantId: string) => {
    const result = await revokeGrant(grantId);
    if (!result.ok) toast("Couldn't revoke the assistant", 'error');
    await refresh();
  };

  const rename = async (name: string) => {
    const result = await renameAssistant(clientId, name);
    if (!result.ok) {
      toast("Couldn't rename the assistant", 'error');
      return false;
    }
    await refresh();
    return true;
  };

  return (
    <Page
      documentTitle={assistant?.clientName ?? 'Assistant'}
      back={path.assistants()}
      backLabel="Assistants"
      headerActions={
        assistant === undefined
          ? undefined
          : [
              ...(assistant.grantId !== null
                ? [
                    {
                      label: 'Revoke',
                      danger: true,
                      primary: true,
                      onClick: () => setRevoking(assistant),
                    },
                  ]
                : [
                    {
                      label: 'Revoked',
                      warning: true,
                      primary: true,
                      onClick: () => setExplaining(true),
                    },
                  ]),
              { label: 'Rename', onClick: () => setRenaming(true) },
            ]
      }
      bottomNav
    >
      {assistants.value === undefined ? (
        assistants.failed ? (
          <EmptyState title="Couldn't load" danger />
        ) : (
          <Space justify="center">
            <Spinner />
          </Space>
        )
      ) : assistant === undefined ? (
        <EmptyState title="Assistant not found">
          <Space direction="vertical" gap="md" align="center">
            <Text tone="muted">It may have been revoked more than 90 days ago.</Text>
            <Button to={path.assistants()}>All assistants</Button>
          </Space>
        </EmptyState>
      ) : (
        <>
          <AssistantCard
            assistant={assistant}
            now={assistants.loadedAt}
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
          {state.status === 'unlocked' && <CallLog library={state.library} clientId={clientId} />}
        </>
      )}
      <RevokedInfoModal
        open={explaining && assistant !== undefined}
        name={assistant?.clientName ?? ''}
        onClose={() => setExplaining(false)}
      />
      <RenameAssistantModal
        open={renaming && assistant !== undefined}
        name={assistant?.clientName ?? ''}
        registeredName={assistant?.registeredName ?? ''}
        onClose={() => setRenaming(false)}
        onRename={rename}
      />
      <RevokeAssistantModal
        assistant={revoking}
        onConfirm={revoke}
        onClose={() => setRevoking(null)}
      />
    </Page>
  );
};
