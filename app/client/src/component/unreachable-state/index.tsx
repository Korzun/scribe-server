import { EmptyState } from '@korzun/design/component';

/** The vault could not be asked for this browser's key; nothing is lost, and a reload tries again. */
export const UnreachableState = () => (
  <EmptyState danger title="Couldn't reach the vault">
    Check your connection and reload.
  </EmptyState>
);
