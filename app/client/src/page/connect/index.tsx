import { Card, Heading, Page, Space, Text } from '@korzun/design/component';
import { Button, TextLink } from '@korzun/design/control';
import { useToast } from '@korzun/design/toast';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';

import { PasswordPromptModal, type PasswordPromptValues } from '~/control';
import {
  approveConnection,
  denyConnection,
  loadConsentClient,
  readConsentRequest,
  type ConsentClient,
} from '~/lib/connect';
import { keyFailure } from '~/lib/key-failure';
import { recallSecretKey, rememberSecretKey } from '~/lib/secret-key-store';

export const INVALID_LINK = 'This connection link is invalid.';
export const LEAD =
  'This assistant will be able to read your meetings through your vault while connected. ' +
  'Disconnect it here at any time.';
export const CAN_DO =
  'It can search and read transcripts, meetings and speakers. It cannot change anything.';
export const WHY_PASSWORD =
  'Approving asks for your password. It unwraps the Library Key here, in your browser, so the ' +
  'vault can answer the assistant.';

type ClientState =
  | { status: 'loading' }
  | { status: 'invalid' }
  | { status: 'ready'; client: ConsentClient };

/**
 * The OAuth consent screen for MCP assistants (spec §10). `ProtectedRoute`
 * has already made sure the owner is signed in, and brought them back here
 * with the query string intact after `/login`. Approve asks for the password
 * again, every time: the browser needs it to unwrap the Library Key for the
 * assistant. Approve and Deny both go through the vault, which answers with
 * the URL to send the browser to, so an unregistered redirect URI can never
 * be followed from this page.
 */
export const ConnectPage = () => {
  const toast = useToast();
  const [params] = useSearchParams();
  const request = useMemo(() => readConsentRequest(params), [params]);

  const [client, setClient] = useState<ClientState>({ status: 'loading' });
  const [remembered] = useState<string | null>(() => recallSecretKey());
  const [prompting, setPrompting] = useState(false);
  const [busy, setBusy] = useState<'approve' | 'deny' | null>(null);

  useEffect(() => {
    if (request === null) return;
    let cancelled = false;
    void loadConsentClient(request.clientId).then((result) => {
      if (cancelled) return;
      setClient(result.ok ? { status: 'ready', client: result.body } : { status: 'invalid' });
    });
    return () => {
      cancelled = true;
    };
  }, [request]);

  const approve = async ({ password, secretKey }: PasswordPromptValues) => {
    if (request === null) return;
    setBusy('approve');
    const result = await approveConnection({
      request,
      password,
      secretKey: remembered ?? secretKey,
    });
    if (!result.ok) {
      setBusy(null);
      toast(keyFailure(result), 'error');
      return;
    }
    if (remembered === null) rememberSecretKey(result.body.secretKey);
    window.location.assign(result.body.redirectUrl);
  };

  const deny = async () => {
    if (request === null) return;
    setBusy('deny');
    const result = await denyConnection(request);
    if (!result.ok) {
      setBusy(null);
      toast(keyFailure(result), 'error');
      return;
    }
    window.location.assign(result.body.redirectUrl);
  };

  const invalid = request === null || client.status === 'invalid';
  const ready = request !== null && client.status === 'ready' ? client.client : null;

  return (
    <Page type="form">
      <Card
        footer={
          ready !== null ? (
            <Space justify="end">
              <Button
                loading={busy === 'deny'}
                disabled={busy !== null}
                onClick={() => void deny()}
              >
                Deny
              </Button>
              <Button
                type="primary"
                loading={busy === 'approve'}
                disabled={busy !== null}
                onClick={() => setPrompting(true)}
              >
                Approve
              </Button>
            </Space>
          ) : undefined
        }
      >
        {invalid ? (
          <Text>{INVALID_LINK}</Text>
        ) : ready === null ? (
          <Text>Loading…</Text>
        ) : (
          <Space direction="vertical" gap="lg">
            <Heading level={2} breakWords>
              Connect{' '}
              {ready.clientUri !== null ? (
                <TextLink href={ready.clientUri} external>
                  {ready.clientName}
                </TextLink>
              ) : (
                ready.clientName
              )}
              ?
            </Heading>
            <Text>{LEAD}</Text>
            <Text>{CAN_DO}</Text>
            <Text size="sm" tone="faint">
              {WHY_PASSWORD}
            </Text>
          </Space>
        )}
      </Card>
      <PasswordPromptModal
        isOpen={prompting}
        title="Unlock for this assistant"
        confirmText="Approve"
        askSecretKey={remembered === null}
        loading={busy === 'approve'}
        onCancel={() => setPrompting(false)}
        onSubmit={(values) => void approve(values)}
      />
    </Page>
  );
};
