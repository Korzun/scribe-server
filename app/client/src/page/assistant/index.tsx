import { Card, EmptyState, Page, Space, Spinner, Text } from '@korzun/design/component';
import { Button } from '@korzun/design/control';
import { useToast } from '@korzun/design/toast';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router';

import { AssistantCard, CallRow, DisconnectAssistantModal, UnlockCard } from '~/component';
import { useLoaded } from '~/hook/use-loaded';
import {
  byDay,
  dayHeading,
  loadAssistants,
  loadCalls,
  type Assistant,
  type Call,
} from '~/lib/activity';
import { disconnectGrant } from '~/lib/dashboard';
import type { UnlockedLibrary } from '~/lib/library-unlock';
import { recallSecretKey } from '~/lib/secret-key-store';
import { useLibraryKey } from '~/provider/library-key';
import { path } from '~/router';

type Log = {
  calls: Call[];
  /** Where the next, older page starts; null when there is none. */
  next: string | null;
  loading: boolean;
  failed: boolean;
};

type CallLogProps = { library: UnlockedLibrary; clientId: string };

/** The calls, newest first, a card per day, a page at a time. */
const CallLog = ({ library, clientId }: CallLogProps) => {
  const [log, setLog] = useState<Log>({ calls: [], next: null, loading: true, failed: false });
  // One clock for the headings, read once: "Today" stays today while the page is open.
  const [now] = useState(() => new Date());

  const loadPage = useCallback(
    async (before: string | null) => {
      setLog((prev) => ({ ...prev, loading: true }));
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
      {byDay(log.calls).map((day) => (
        <Card key={day.key} title={dayHeading(day.key, now)}>
          <Space direction="vertical" gap="sm">
            {day.calls.map((call) => (
              <CallRow key={call.id} call={call} />
            ))}
          </Space>
        </Card>
      ))}
      {log.next !== null && (
        <Space justify="center">
          <Button loading={log.loading} onClick={() => void loadPage(log.next)}>
            Show older
          </Button>
        </Space>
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
  const [disconnecting, setDisconnecting] = useState<Assistant | null>(null);
  const assistant = assistants.value?.assistants.find((a) => a.clientId === clientId);

  const disconnect = async (grantId: string) => {
    const result = await disconnectGrant(grantId);
    if (!result.ok) toast("Couldn't disconnect the assistant", 'error');
    await refresh();
  };

  const calls = (n: number) => (n === 1 ? '1 call' : `${n} calls`);

  return (
    <Page
      documentTitle={assistant?.clientName ?? 'Assistant'}
      back={path.assistants()}
      backLabel="Assistants"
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
            <Text tone="muted">It may have been disconnected more than 90 days ago.</Text>
            <Button to={path.assistants()}>All assistants</Button>
          </Space>
        </EmptyState>
      ) : (
        <>
          <AssistantCard
            assistant={assistant}
            now={assistants.loadedAt}
            onDisconnect={setDisconnecting}
            showActivity={false}
          />
          <Text size="sm" tone="muted">
            {calls(assistant.callCount)} in the last 90 days
          </Text>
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
      <DisconnectAssistantModal
        assistant={disconnecting}
        onConfirm={disconnect}
        onClose={() => setDisconnecting(null)}
      />
    </Page>
  );
};
