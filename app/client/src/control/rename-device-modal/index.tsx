import { Button, Modal, TextInput } from '@korzun/design/control';
import { useOpenKey } from '@korzun/design/hooks';
import { useId, useState } from 'react';

import { useSubmit } from '~/hook/use-submit';

export type RenameDeviceModalProps = {
  open: boolean;
  /** The Mac's current name, which the field starts with. */
  name: string;
  onClose: () => void;
  /** Resolves true when the new name was saved; the dialog then closes. */
  onRename: (name: string) => Promise<boolean>;
};

/**
 * Renames a Mac: one Name field, Cancel and Rename. An empty or unchanged name
 * closes without a request, and a failed save keeps the dialog open.
 */
export const RenameDeviceModal = (props: RenameDeviceModalProps) => {
  // Every open starts again from the Mac's current name.
  const key = useOpenKey(props.open);
  return <RenameDeviceDialog key={key} {...props} />;
};

const RenameDeviceDialog = ({ open, name, onClose, onRename }: RenameDeviceModalProps) => {
  const formId = useId();
  const [draft, setDraft] = useState<string | undefined>(name);
  // A second Enter while the first save is in flight sends nothing more.
  const [submit, pending] = useSubmit(async () => {
    const next = (draft ?? '').trim();
    if (next === '' || next === name) {
      onClose();
      return;
    }
    if (await onRename(next)) onClose();
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      canDismiss={!pending}
      title="Rename Mac"
      // A closed dialog renders no field: the Name field exists only while it is open.
      keepMounted={false}
      footer={
        <>
          <Button type="text" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="primary" submit form={formId} loading={pending}>
            Rename
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit}>
        <TextInput
          name="device-name"
          ariaLabel="Name"
          layout="vertical"
          value={draft}
          maxLength={64}
          autoComplete="off"
          onChange={setDraft}
        />
      </form>
    </Modal>
  );
};
