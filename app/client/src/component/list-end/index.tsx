import { Space, Spinner, Text } from '@korzun/design/component';
import { Button } from '@korzun/design/control';
import { useEffect, useRef } from 'react';

export type ListEndProps = {
  /** Whether an older page is left to load; nothing renders at the end. */
  hasMore: boolean;
  loading: boolean;
  failed: boolean;
  /** Loads the next, older page. */
  onLoadMore: () => void;
  /** What the list holds, for the spinner's label and the error: "older activity". */
  what: string;
};

/**
 * The end of a paged list: when it scrolls within reach, the next page loads,
 * with a spinner while it does and Try again when it fails (no retry on its
 * own). Renders nothing once the list has no more.
 */
export const ListEnd = ({ hasMore, loading, failed, onLoadMore, what }: ListEndProps) => {
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = sentinel.current;
    if (target === null || !hasMore || loading || failed) return;
    if (typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          onLoadMore();
        }
      },
      { rootMargin: '400px' }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMore, loading, failed, onLoadMore]);

  if (!hasMore) return null;
  return (
    <div ref={sentinel}>
      <Space justify="center">
        {failed ? (
          <Space direction="vertical" align="center" gap="sm">
            <Text tone="danger">Couldn't load {what}</Text>
            <Button onClick={onLoadMore}>Try again</Button>
          </Space>
        ) : (
          loading && <Spinner label={`Loading ${what}`} />
        )}
      </Space>
    </div>
  );
};
