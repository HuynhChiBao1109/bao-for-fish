import { useId, useState } from "react";

import * as api from "../../api/client";
import type { Egg } from "../../api/types";
import { useAct, useBusy } from "../../state/store";
import { Button, Dialog, Field, TextInput } from "../../ui";

const MAX_NAME = 24;

type HatchDialogProps = {
  egg: Egg;
  onClose: () => void;
  /** Called with the new fry's id once the server has hatched the egg. */
  onHatched: (fishId: number | null) => void;
};

/** Mount it to open it. Naming is optional: the hatchery names the fry when the field is empty. */
export default function HatchDialog({ egg, onClose, onHatched }: HatchDialogProps) {
  const act = useAct();
  const hatching = useBusy(`hatch:${egg.id}`);
  const locked = useBusy();
  const [name, setName] = useState("");
  const formId = useId();
  const mystery = egg.rarity === null && egg.source === "shop";

  const hatch = async () => {
    const mutation = await act(`hatch:${egg.id}`, () => api.hatchEgg(egg.id, name.trim() || undefined));
    if (mutation) onHatched(mutation.outcome.fish_id);
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Name the fry"
      lede={mystery ? "The mystery egg is ready. The fry goes to the display tank." : `The ${egg.species_name} egg is ready. The fry goes to the display tank.`}
      width={420}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={formId} busy={hatching} disabled={locked}>
            Hatch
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
          void hatch();
        }}
      >
        <Field label="Name" hint={`Optional, 1 to ${MAX_NAME} characters. Leave it empty and the hatchery picks a name.`}>
          <TextInput value={name} maxLength={MAX_NAME} autoComplete="off" spellCheck={false} placeholder="A name for the fry" onChange={(event) => setName(event.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}
