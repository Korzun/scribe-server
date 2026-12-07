import { Space, Text } from '@korzun/design/component';
import { Button, Modal, TextInput } from '@korzun/design/control';
import { useOpenKey } from '@korzun/design/hooks';
import { useId, useState } from 'react';

import { useSubmit } from '~/hook/use-submit';

export type RenameAssistantModalProps = {
  open: boolean;
  /** What the owner calls it now, which the field starts with. */
  name: string;
  /** The name it registered with: the placeholder, and what a blank field goes back to. */
  registeredName: string;
  onClose: () => void;
  /** Resolves true when the name was saved; the dialog then closes. Blank restores the registered name. */
  onRename: (name: string) => Promise<boolean>;
};

/**
 * Renames an assistant: a line on what blank does, one unlabelled field, Cancel and Rename. A blank field goes
 * back to the name it registered with; an unchanged one closes without a
 * request, and a failed save keeps the dialog open.
 */
export const RenameAssistantModal = (props: RenameAssistantModalProps) => {
  // Every open starts again from the current name.
  const key = useOpenKey(props.open);
  return <RenameAssistantDialog key={key} {...props} />;
};

const RenameAssistantDialog = ({
  open,
  name,
  registeredName,
  onClose,
  onRename,
}: RenameAssistantModalProps) => {
  const formId = useId();
  const [draft, setDraft] = useState<string | undefined>(name);
  // A second Enter while the first save is in flight sends nothing more.
  const [submit, pending] = useSubmit(async () => {
    const next = (draft ?? '').trim();
    const shown = next === '' ? registeredName : next;
    if (shown === name) {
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
      title="Rename assistant"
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
      <Space direction="vertical" gap="md">
        <Text>Leave blank to use its own name, “{registeredName}”.</Text>
        <form id={formId} onSubmit={submit}>
          <TextInput
            name="assistant-name"
            ariaLabel="Name"
            layout="vertical"
            value={draft}
            placeholder={registeredName}
            maxLength={64}
            autoComplete="off"
            onChange={setDraft}
          />
        </form>
      </Space>
    </Modal>
  );
};
