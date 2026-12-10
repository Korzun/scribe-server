import { Card, ErrorMessage, Page, Space, Text } from '@korzun/design/component';
import { Button, Checkbox, TextInput } from '@korzun/design/control';
import { useToast } from '@korzun/design/toast';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';

import { ScribeLogo, SignInBackground } from '~/component';
import { useSubmit } from '~/hook/use-submit';
import { api, serverMessage } from '~/lib/api';
import { fromBase64, toBase64 } from '~/lib/bytes';
import { parseSecretKey } from '~/lib/codes';
import { deriveAccountKeys, passwordBytes } from '~/lib/kdf';
import { forgetSecretKey, loadSecretKey, rememberSecretKey } from '~/lib/secret-key-store';
import { extractAccessToken } from '~/lib/token';
import { useLibraryKey } from '~/provider/library-key';
import { path } from '~/router';

const NETWORK_ERROR = 'Network error — please try again';

type Status = { libraryExists: boolean; version: string };
type Salts = { passwordSalt: string; recoverySalt: string };

/**
 * Sign-in with the two secrets (spec §3): the password and the Secret Key.
 * Neither leaves the browser; both feed the key derivation here, and only the
 * derived `authKey` is posted. The owner may tick "Remember Secret Key on
 * this device": it is kept as a non-extractable browser key, and from then on
 * only the password is asked for, until "Forget this device".
 */
export const LoginPage = () => {
  const navigate = useNavigate();
  const showToast = useToast();
  const { signIn } = useLibraryKey();
  // Read once: the next sign-in clears it.

  // null while GET /status is in flight.
  const [libraryExists, setLibraryExists] = useState<boolean | null>(null);
  const [password, setPassword] = useState<string | undefined>();
  const [secretKeyText, setSecretKeyText] = useState<string | undefined>();
  const [keyError, setKeyError] = useState(false);
  const [remember, setRemember] = useState(false);
  // The Secret Key this browser remembers: undefined while loading, null when none.
  const [remembered, setRemembered] = useState<CryptoKey | null | undefined>();

  useEffect(() => {
    let cancelled = false;
    void api<Status>('/api/v1/status').then((result) => {
      if (cancelled) return;
      // An unreachable status check still shows the form: sign-in reports
      // the network failure itself, which says more than a blank page.
      setLibraryExists(result.ok ? result.body.libraryExists : true);
    });
    void loadSecretKey().then((key) => {
      if (!cancelled) setRemembered(key);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // A fresh vault has no library to sign in to: it is set up from the browser.
  useEffect(() => {
    if (libraryExists === false) void navigate(path.setup(), { replace: true });
  }, [libraryExists, navigate]);

  const [submitAction, isPending] = useSubmit(async () => {
    const secretKey = remembered ?? parseSecretKey(secretKeyText ?? '');
    if (secretKey === null) {
      setKeyError(true);
      return;
    }
    setKeyError(false);

    const salts = await api<Salts>('/api/v1/library/salts');
    if (!salts.ok) {
      if (salts.status === 404) setLibraryExists(false);
      else showToast(salts.status === 0 ? NETWORK_ERROR : salts.error, 'error');
      return;
    }

    let authKey: Uint8Array;
    let kek: Uint8Array;
    try {
      ({ authKey, kek } = await deriveAccountKeys({
        secret: passwordBytes(password ?? ''),
        secretKey,
        salt: fromBase64(salts.body.passwordSalt),
      }));
    } catch {
      // WebCrypto exists only in a secure context (HTTPS or localhost).
      showToast('This browser cannot derive your keys here — open the vault over HTTPS', 'error');
      return;
    }

    const result = await api<unknown>('/api/v1/session', {
      method: 'POST',
      body: JSON.stringify({ authKey: toBase64(authKey) }),
    });
    if (result.ok) {
      const accessToken = extractAccessToken(result.body);
      if (accessToken === null) {
        showToast('Unexpected response from server', 'error');
        return;
      }
      // Only when asked, and only a typed key: a remembered one is kept already.
      if (remember && secretKey instanceof Uint8Array) await rememberSecretKey(secretKey);
      // Signed in and unlocked together, with the key sign-in already derived.
      if (!(await signIn(accessToken, kek))) {
        showToast("Couldn't unlock your library in this browser — try signing in again", 'error');
      }
      return;
    }
    switch (result.status) {
      case 401:
        showToast('Invalid credentials', 'error');
        break;
      case 404:
        setLibraryExists(false);
        break;
      case 429:
        // Not a credentials failure, so "Invalid credentials" would be wrong
        // and would not clear on a correct retry.
        showToast(
          serverMessage(result) ??
            (result.retryAfterSeconds !== undefined
              ? `Too many attempts — try again in ${result.retryAfterSeconds} seconds`
              : 'Too many attempts — please wait a moment and try again'),
          'error'
        );
        break;
      case 0:
        showToast(NETWORK_ERROR, 'error');
        break;
      default:
        showToast(result.error, 'error');
    }
  });

  const forgetDevice = async () => {
    if (!(await forgetSecretKey())) {
      showToast("Couldn't forget the Secret Key on this device", 'error');
      return;
    }
    setRemembered(null);
    setRemember(false);
  };

  // null while the status loads; false while redirecting to setup.
  if (!libraryExists || remembered === undefined) return null;

  return (
    <SignInBackground>
      <Page type="form">
        <ScribeLogo />
        <Card>
          <form onSubmit={submitAction}>
            <Space direction="vertical" gap="xxl">
              <Space direction="vertical" gap="md">
                <TextInput
                  placeholder="Password"
                  name="password"
                  autoComplete="current-password"
                  onChange={setPassword}
                  password
                  value={password}
                />
                {remembered === null && (
                  <>
                    <TextInput
                      placeholder="Secret Key"
                      name="secretKey"
                      autoCapitalize="characters"
                      autoComplete="off"
                      onChange={(next) => {
                        setSecretKeyText(next);
                        setKeyError(false);
                      }}
                      value={secretKeyText}
                    />
                    <ErrorMessage>{keyError && "That doesn't look like a Secret Key"}</ErrorMessage>
                    {/* The box is sized in em, so the smaller text shrinks it too, to the fields' scale. */}
                    <Text as="div" size="md">
                      <Checkbox
                        name="remember"
                        label="Remember me"
                        checked={remember}
                        onChange={setRemember}
                      />
                    </Text>
                  </>
                )}
              </Space>
              <Button submit loading={isPending} type="primary">
                Sign In
              </Button>
            </Space>
          </form>
        </Card>
        {remembered === null ? (
          // Alone, it spans the card's width.
          <Space direction="vertical">
            <Button to={path.recover()}>Forgot password</Button>
          </Space>
        ) : (
          <Space justify="between" wrap gap="sm">
            <Button to={path.recover()}>Forgot password</Button>
            <Button onClick={() => void forgetDevice()}>Forget this device</Button>
          </Space>
        )}
      </Page>
    </SignInBackground>
  );
};
