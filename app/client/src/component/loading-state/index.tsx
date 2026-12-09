import { Space, Spinner, Text } from '@korzun/design/component';

import { useStyle } from './style';

export type LoadingStateProps = {
  /** What is loading, for the visible line; "Loading…" by default. */
  title?: string;
};

/**
 * A list still loading, in the empty state's place and type: a spinner and
 * the line that names the load. The line names it, so the spinner is
 * decorative and the block is announced as a status.
 */
export const LoadingState = ({ title = 'Loading…' }: LoadingStateProps) => {
  const styles = useStyle();
  return (
    <div role="status" className={styles.root}>
      <Space justify="center" align="center" gap="md">
        <Text size="lg" tone="muted" className={styles.spinner}>
          <Spinner decorative />
        </Text>
        <Text size="lg" weight="semibold" tone="muted">
          {title}
        </Text>
      </Space>
    </div>
  );
};
