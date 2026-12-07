import { ThemeProvider } from '@korzun/design/theme';
import { ToastProvider } from '@korzun/design/toast';
import { render, type RenderOptions } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { MemoryRouter } from 'react-router';

import {
  Context as AuthContext,
  type AuthContext as AuthContextType,
} from './provider/auth/context';
import {
  Context as LibraryKeyContext,
  type LibraryKeyContext as LibraryKeyContextType,
} from './provider/library-key/context';
import { scribeTheme } from './theme';

interface RenderWithProvidersOptions extends Omit<RenderOptions, 'wrapper'> {
  /** Overrides for the auth context; signed out and settled by default. */
  auth?: Partial<AuthContextType>;
  /** Overrides for the library key; locked by default. */
  libraryKey?: Partial<LibraryKeyContextType>;
  initialEntries?: string[];
}

/**
 * Renders inside the app's real theme and toast providers and a MemoryRouter,
 * with a FIXED auth context: screens are tested against the auth state they
 * are given, and `provider/auth/provider.test.tsx` covers the provider itself.
 */
export function renderWithProviders(
  ui: ReactElement,
  { auth = {}, libraryKey = {}, initialEntries, ...options }: RenderWithProvidersOptions = {}
) {
  const authState: AuthContextType = {
    signedIn: false,
    loading: false,
    signIn: () => undefined,
    signOut: async () => undefined,
    ...auth,
  };
  const keyState: LibraryKeyContextType = {
    state: { status: 'locked', reason: 'new' },
    unlock: async () => ({ ok: true, status: 200, body: undefined }),
    adoptKek: async () => undefined,
    lock: async () => undefined,
    ...libraryKey,
  };

  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <MemoryRouter initialEntries={initialEntries}>
        <ThemeProvider extend={scribeTheme}>
          <ToastProvider>
            <AuthContext.Provider value={authState}>
              <LibraryKeyContext.Provider value={keyState}>{children}</LibraryKeyContext.Provider>
            </AuthContext.Provider>
          </ToastProvider>
        </ThemeProvider>
      </MemoryRouter>
    );
  }
  return render(ui, { wrapper: Wrapper, ...options });
}
