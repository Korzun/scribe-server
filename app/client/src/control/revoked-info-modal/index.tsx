import { Text } from '@korzun/design/component';
import { Button, Modal } from '@korzun/design/control';
import type { ReactNode } from 'react';

export type RevokedInfoModalProps = {
  open: boolean;
  onClose: () => void;
  /** What revoking meant for this one, in a sentence or two. */
  children: ReactNode;
};

/** What Revoked means, opened from the Revoked action or chip on an assistant's or a Mac's page. */
export const RevokedInfoModal = ({ open, onClose, children }: RevokedInfoModalProps) => (
  <Modal
    open={open}
    onClose={onClose}
    title="Revoked"
    footer={
      <Button type="primary" onClick={onClose}>
        OK
      </Button>
    }
  >
    <Text tone="secondary">{children}</Text>
  </Modal>
);
