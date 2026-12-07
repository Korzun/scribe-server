import { Button, Modal } from '@korzun/design/control';

export type RevokedInfoModalProps = {
  open: boolean;
  /** The assistant's name, for the explanation. */
  name: string;
  onClose: () => void;
};

/** What Revoked means, opened from the Revoked chip on an assistant's page. */
export const RevokedInfoModal = ({ open, name, onClose }: RevokedInfoModalProps) => (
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
    {name} can no longer read your meetings: its access was revoked, and its tokens stopped working
    at once. Its activity stays here for 90 days. To use it again, connect it from the assistant and
    approve it here.
  </Modal>
);
