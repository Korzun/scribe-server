import { Space, Text } from '@korzun/design/component';
import type { ReactNode } from 'react';

/** One label and value line of a card's figures. */
export const Stat = ({ label, value }: { label: string; value: ReactNode }) => (
  <Space justify="between">
    <Text tone="muted">{label}</Text>
    <Text>{value}</Text>
  </Space>
);
