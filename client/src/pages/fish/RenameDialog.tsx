import { useId, useState } from "react";

import type { Fish } from "../../api/types";
import type { Care } from "../../fish/useCare";
import { Button, Dialog, Field, TextInput } from "../../ui";

const MAX_NAME = 24;

type RenameDialogProps = {
  fish: Fish;
  care: Care;
  onClose: () => void;
};

/** Mount it to open it; unmount on close, so every opening starts from the current name. */
export default function RenameDialog({ fish, care, onClose }: RenameDialogProps) {
  const [name, setName] = useState(fish.name);
  const formId = useId();
  const next = name.trim();
  const valid = next.length >= 1 && next.length <= MAX_NAME;
  const saving = care.pending === "rename";

  const save = async () => {
    if (!valid) return;
    if (next === fish.name || (await care.rename(next))) onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Rename ${fish.name}`}
      width={420}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={formId} busy={saving} disabled={!valid || care.locked}>
            Rename
          </Button>
        </>
      }
    >
      <form
        id={formId}
        // The native dialog focuses the first element marked autofocus when it opens.
        ref={(form) => form?.querySelector("input")?.setAttribute("autofocus", "")}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Field label="Name" hint={`1 to ${MAX_NAME} characters`} error={valid ? undefined : "A name needs at least one character."}>
          <TextInput value={name} maxLength={MAX_NAME} autoComplete="off" spellCheck={false} onChange={(event) => setName(event.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}
