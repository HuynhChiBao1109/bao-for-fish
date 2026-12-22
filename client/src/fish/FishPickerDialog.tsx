import type { ReactNode } from "react";

import type { Fish } from "../api/types";
import { Dialog, EmptyState } from "../ui";
import { FishRow } from "./FishTile";
import { ConditionTag } from "./tags";
import styles from "./fish.module.css";

type FishPickerDialogProps = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  lede?: ReactNode;
  fish: Fish[];
  onPick: (fish: Fish) => void;
  selectedId?: number | null;
  /** Return a short reason to disable a fish, or "" / undefined when it can be picked. */
  disabledReason?: (fish: Fish) => string | undefined;
  /** Shown when `fish` is empty. */
  emptyText?: string;
};

/** Choose one fish from a list. Used for breeding pairs and market listings. */
export default function FishPickerDialog({ open, onClose, title, lede, fish, onPick, selectedId, disabledReason, emptyText = "No fish to choose from." }: FishPickerDialogProps) {
  return (
    <Dialog open={open} onClose={onClose} title={title} lede={lede} width={480}>
      {fish.length === 0 ? (
        <EmptyState title={emptyText} />
      ) : (
        <div className={styles.pickerList}>
          {fish.map((item) => {
            const reason = disabledReason?.(item) || undefined;
            return (
              <FishRow
                key={item.id}
                fish={item}
                selected={item.id === selectedId}
                disabled={Boolean(reason)}
                reason={reason}
                onClick={() => onPick(item)}
                aside={!reason && <ConditionTag condition={item.condition} />}
              />
            );
          })}
        </div>
      )}
    </Dialog>
  );
}
