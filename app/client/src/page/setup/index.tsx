import { Card, ErrorMessage, Page, Space, Text } from '@korzun/design/component';
import { Button, Checkbox, TextInput } from '@korzun/design/control';
import { useToast } from '@korzun/design/toast';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';

import { ScribeLogo } from '~/component';
import { useSubmit } from '~/hook/use-submit';
import { api, serverMessage } from '~/lib/api';
import { createLibrary, type Kit, KIT_FILE_NAME, kitFileText, prepareLibrary } from '~/lib/setup';
import { extractAccessToken } from '~/lib/token';
import { useLibraryKey } from '~/provider/library-key';
import { path } from '~/router';

const MIN_SETUP_CODE_LENGTH = 12;

const CHOOSE_PASSWORD =
  'Choose a password. It is never sent to the vault and cannot be recovered without the kit on the next step.';
const MISMATCH = "The passwords don't match";
const SHORT_SETUP_CODE = `The setup code is at least ${MIN_SETUP_CODE_LENGTH} characters`;
const KIT_INTRO =
  'This is your kit. The Secret Key and your password together unlock the library; a recovery code replaces a forgotten password, once, and needs the Secret Key too. Nothing here can be shown again.';
const SAVED = 'I have saved my Secret Key and recovery codes somewhere safe.';
const NO_CRYPTO = 'This browser cannot derive your keys here — open the vault over HTTPS';
const NETWORK_ERROR = 'Network error — please try again';
const LIBRARY_EXISTS = 'A library already exists here — sign in';

type Status = { libraryExists: boolean; version: string; publicUrl: string | null };

/**
 * First-run setup (Docker-first design §7). A fresh vault has no library;
 * this page makes one from the browser. Step one takes a password and the
 * setup code; step two generates the kit here, shows it, and creates the
 * library only once the owner says the kit is saved. A wrong setup code keeps
 * the kit on screen so the owner retries with the same Secret Key.
 */
export const SetupPage = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const { signIn } = useLibraryKey();

  // null while GET /status is in flight.
  const [status, setStatus] = useState<Status | null>(null);
  const [password, setPassword] = useState<string | undefined>();
  const [confirm, setConfirm] = useState<string | undefined>();
  const [setupCode, setSetupCode] = useState<string | undefined>();
  const [mismatch, setMismatch] = useState(false);
  const [shortCode, setShortCode] = useState(false);
  const [kit, setKit] = useState<Kit | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void api<Status>('/api/v1/status').then((result) => {
      if (cancelled) return;
      if (result.ok && result.body.libraryExists) {
        void navigate(path.login(), { replace: true });
        return;
      }
      // An unreachable status check still shows the form: creation reports
      // the failure itself.
      setStatus(result.ok ? result.body : { libraryExists: false, version: '', publicUrl: null });
    });
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  const incomplete = !password || !confirm || !setupCode;

  const [continueAction, preparing] = useSubmit(async () => {
    if ((password ?? '') !== (confirm ?? '')) {
      setMismatch(true);
      return;
    }
    if (Array.from(setupCode ?? '').length < MIN_SETUP_CODE_LENGTH) {
      setShortCode(true);
      return;
    }
    if (incomplete) return;
    try {
      setKit(await prepareLibrary(password));
    } catch {
      // WebCrypto exists only in a secure context (HTTPS or localhost).
      toast(NO_CRYPTO, 'error');
    }
  });

  const [createAction, creating] = useSubmit(async () => {
    if (kit === null || !saved || !setupCode) return;
    const result = await createLibrary(kit, setupCode);
    if (result.ok) {
      const session = await api<unknown>('/api/v1/session', {
        method: 'POST',
        body: JSON.stringify({ authKey: kit.authKey }),
      });
      const accessToken = session.ok ? extractAccessToken(session.body) : null;
      if (accessToken === null) {
        // The library exists; only the automatic sign-in failed.
        toast('Library created — sign in with your password and Secret Key', 'success');
        void navigate(path.login());
        return;
      }
      if (!(await signIn(accessToken, kit.kek))) {
        toast('Library created — sign in with your password and Secret Key', 'success');
        void navigate(path.login());
      }
      return;
    }
    switch (result.status) {
      case 409:
        toast(LIBRARY_EXISTS, 'error');
        void navigate(path.login());
        break;
      case 429:
        toast(
          serverMessage(result) ??
            (result.retryAfterSeconds !== undefined
              ? `Too many attempts — try again in ${result.retryAfterSeconds} seconds`
              : 'Too many attempts — please wait a moment and try again'),
          'error'
        );
        break;
      case 0:
        toast(NETWORK_ERROR, 'error');
        break;
      default:
        // 403: wrong or missing setup code. The kit stays; only the code changes.
        toast(result.error, 'error');
    }
  });

  const vaultUrl = status?.publicUrl ?? window.location.origin;

  const download = () => {
    if (kit === null) return;
    const url = URL.createObjectURL(new Blob([kitFileText(kit, vaultUrl)], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = KIT_FILE_NAME;
    link.click();
    URL.revokeObjectURL(url);
  };

  const copy = async () => {
    if (kit === null) return;
    try {
      await navigator.clipboard.writeText(kitFileText(kit, vaultUrl));
      toast('Kit copied', 'success');
    } catch {
      toast("Couldn't copy — select the text and copy it by hand", 'error');
    }
  };

  if (status === null) return null;

  return (
    <Page type="form">
      <ScribeLogo />
      {kit === null ? (
        <Card title="Create your library">
          <form onSubmit={continueAction}>
            <Space direction="vertical" gap="xxl">
              <Text tone="secondary">{CHOOSE_PASSWORD}</Text>
              <Space direction="vertical" gap="md">
                <TextInput
                  placeholder="Password"
                  name="password"
                  autoComplete="new-password"
                  password
                  onChange={(next) => {
                    setPassword(next);
                    setMismatch(false);
                  }}
                  value={password}
                />
                <TextInput
                  placeholder="Confirm password"
                  name="confirmPassword"
                  autoComplete="new-password"
                  password
                  onChange={(next) => {
                    setConfirm(next);
                    setMismatch(false);
                  }}
                  value={confirm}
                />
                <ErrorMessage>{mismatch && MISMATCH}</ErrorMessage>
                <TextInput
                  placeholder="Setup code"
                  name="setupCode"
                  autoComplete="off"
                  password
                  onChange={(next) => {
                    setSetupCode(next);
                    setShortCode(false);
                  }}
                  value={setupCode}
                />
                <ErrorMessage>{shortCode && SHORT_SETUP_CODE}</ErrorMessage>
              </Space>
              <Button submit disabled={incomplete} loading={preparing} type="primary">
                Continue
              </Button>
            </Space>
          </form>
        </Card>
      ) : (
        <Card title="Your kit">
          <form onSubmit={createAction}>
            <Space direction="vertical" gap="xl">
              <Text tone="secondary">{KIT_INTRO}</Text>
              <Space direction="vertical" gap="xs">
                <Text size="sm" tone="secondary">
                  Secret Key
                </Text>
                {/* The one place the Secret Key is shown in full. */}
                <Text size="lg" mono breakWords>
                  {kit.secretKey}
                </Text>
              </Space>
              <Space direction="vertical" gap="xs">
                <Text size="sm" tone="secondary">
                  Recovery codes
                </Text>
                <Space as="ul" direction="vertical" gap="xs">
                  {kit.recoveryCodes.map((code) => (
                    <li key={code}>
                      <Text mono>{code}</Text>
                    </li>
                  ))}
                </Space>
              </Space>
              <Space>
                <Button onClick={() => void copy()}>Copy</Button>
                <Button onClick={download}>Download kit</Button>
              </Space>
              <Checkbox name="saved" label={SAVED} checked={saved} onChange={setSaved} />
              <TextInput
                placeholder="Setup code"
                name="setupCode"
                autoComplete="off"
                password
                onChange={setSetupCode}
                value={setupCode}
              />
              <Button submit disabled={!saved || !setupCode} loading={creating} type="primary">
                Create library
              </Button>
            </Space>
          </form>
        </Card>
      )}
      <Button to={path.login()}>Already have a library? Sign in</Button>
    </Page>
  );
};
