import { createContext } from 'react';

export interface AuthContext {
  /** True iff a valid, unexpired owner token is present. */
  signedIn: boolean;
  /** True only during the mount-time silent-refresh attempt. */
  loading: boolean;
  /** Stores a freshly issued access token; AuthProvider and the route guards take it from there. */
  signIn: (accessToken: string) => void;
  /**
   * Ends the session server-side (best effort) and clears the token. `keepPlace`
   * (an idle timeout) brings the owner back to the page they were on after signing
   * in again; without it (the owner chose to sign out) they start on the home page.
   */
  signOut: (options?: { keepPlace?: boolean }) => Promise<void>;
  /** True after a sign-out the owner chose, until they sign in again: there is no page to return to. */
  signedOutOnPurpose: boolean;
}

export const Context = createContext<AuthContext>({
  signedIn: false,
  loading: true,
  signIn: () => undefined,
  signOut: async () => undefined,
  signedOutOnPurpose: false,
});
