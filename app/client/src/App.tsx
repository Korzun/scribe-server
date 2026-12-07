import { DocumentTitleProvider } from '@korzun/design/component';
import { ThemeProvider } from '@korzun/design/theme';
import { ToastProvider } from '@korzun/design/toast';
import type { ReactNode } from 'react';

import { buildProvidersTree } from './provider';
import { AuthProvider } from './provider/auth';
import { LibraryKeyProvider } from './provider/library-key';
import { AppRouter } from './router/';
import { scribeTheme } from './theme';

// Tabs read "Devices · Scribe"; a page with no title reads "Scribe".
const DocumentTitle = ({ children }: { children: ReactNode }) => (
  <DocumentTitleProvider appName="Scribe">{children}</DocumentTitleProvider>
);

// `ThemeProvider` is first, so it renders outermost — `buildProvidersTree`
// nests each subsequent entry inside the previous one. Scribe has one owner,
// so the appearance choice is saved for the device (no `identity`).
const ProvidersTree = buildProvidersTree([
  [ThemeProvider, { extend: scribeTheme }],
  [DocumentTitle],
  [AuthProvider],
  [LibraryKeyProvider],
  [ToastProvider],
]);

export const App = () => (
  <ProvidersTree>
    <AppRouter />
  </ProvidersTree>
);
