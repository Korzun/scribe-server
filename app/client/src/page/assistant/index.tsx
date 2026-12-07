import { EmptyState, Heading, Page, Space, Spinner, Text } from '@korzun/design/component';
import { Button } from '@korzun/design/control';
import { useToast } from '@korzun/design/toast';
import { useCallback, useState } from 'react';
import { useParams } from 'react-router';

import { AssistantCard, CallRow, ListEnd, RevokeAssistantModal, UnlockCard } from '~/component';
import { RenameAssistantModal, RevokedInfoModal } from '~/control';
import { useLoaded } from '~/hook/use-loaded';
import { usePagedList, type ListPage } from '~/hook/use-paged-list';
import {
  loadAssistants,
  loadCalls,
  renameAssistant,
  type Assistant,
  type Call,
} from '~/lib/activity';
import { revokeGrant } from '~/lib/dashboard';
import type { UnlockedLibrary } from '~/lib/library-unlock';
import { recallSecretKey } from '~/lib/secret-key-store';
import { bySession, sessionHeading } from '~/lib/sessions';
import { useLibraryKey } from '~/provider/library-key';
import { path } from '~/router';

import { useStyle } from './style';

type CallLogProps = { library: UnlockedLibrary; clientId: string };

/**
 * The calls, newest first, on the page under a heading per session. Older
 * pages load as the end of the list scrolls near, with a spinner while one
 * loads and Try again when one fails.
 */
const CallLog = ({ library, clientId }: CallLogProps) => {
  const styles = useStyle();
  // One clock for the headings, read once: "Today" stays today while the page is open.
  const [now] = useState(() => new Date());
  const fetchPage = useCallback(
    async (before: string | null): Promise<ListPage<Call, string> | null> => {
      const res = await loadCalls(library, clientId, before);
      return res.ok ? { items: res.body.calls, next: res.body.nextCursor } : null;
    },
    [library, clientId]
  );
  const log = usePagedList(fetchPage);

  if (log.items.length === 0) {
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
      {bySession(log.items, (call) => call.id).map((session) => (
        <Space key={session.key} direction="vertical" gap="sm">
          <Heading level={2} size="sm" className={styles.session}>
            {sessionHeading(session, now)}
          </Heading>
          {session.items.map((call) => (
            <CallRow key={call.id} call={call} />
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
        onClose={() => setExplaining(false)}
      >
        {assistant?.clientName} can no longer read your meetings: its access was revoked, and its
        tokens stopped working at once. Its activity stays here for 90 days. To use it again,
        connect it from the assistant and approve it here.
      </RevokedInfoModal>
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
