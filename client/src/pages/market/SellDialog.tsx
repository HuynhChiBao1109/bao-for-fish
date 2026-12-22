import { useId, useState } from "react";
import { Info } from "lucide-react";

import * as api from "../../api/client";
import type { Fish } from "../../api/types";
import { FishRow } from "../../fish/FishTile";
import { RarityTag } from "../../fish/tags";
import { formatNumber } from "../../lib/format";
import { useAct, useBusy, useCatalog, useFishList } from "../../state/store";
import { Button, Dialog, Field, Pearls, TextInput } from "../../ui";
import { marketFee, sellBlock, sellBlockSentence } from "./marketRules";
import styles from "./market.module.css";

type SellDialogProps = {
  fish: Fish;
  onClose: () => void;
  /** Called after the listing was created. */
  onListed: () => void;
};

/** Set a price and put one fish on the market. Mount with `key={fish.id}`. */
export default function SellDialog({ fish, onClose, onListed }: SellDialogProps) {
  const fishList = useFishList();
  const { rules } = useCatalog();
  const act = useAct();
  const key = `list:${fish.id}`;
  const listing = useBusy(key);
  const locked = useBusy();
  const formId = useId();
  const [price, setPrice] = useState("");
  // Judged once, when the dialog opens: after a successful listing the fish is
  // "already listed", and that must not flash up while the dialog closes.
  const [block] = useState(() => sellBlock(fish, fishList));

  const min = rules.market_min_price;
  const max = rules.market_max_price;
  const amount = Number(price);
  const entered = price.trim() !== "";
  const valid = entered && Number.isInteger(amount) && amount >= min && amount <= max;
  const fee = valid ? marketFee(amount, rules.market_fee_percent) : 0;

  const submit = async () => {
    if (!valid || block) return;
    const result = await act(key, () => api.createListing(fish.id, amount));
    if (result) onListed();
  };

  if (block) {
    return (
      <Dialog
        open
        onClose={onClose}
        width={480}
        title={`${fish.name} cannot be listed`}
        footer={
          <Button variant="quiet" onClick={onClose}>
            Close
          </Button>
        }
      >
        <div className={styles.sellFish}>
          <FishRow fish={fish} aside={<RarityTag rarity={fish.rarity} />} />
        </div>
        <div className={styles.notice} data-tone="warn" role="note">
          <Info size={16} aria-hidden="true" />
          <p>{sellBlockSentence(block, fish)}</p>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      onClose={onClose}
      width={480}
      title={`Sell ${fish.name}`}
      lede="Set a price in pearls. Another keeper adopts the fish by paying it."
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={formId} busy={listing} disabled={!valid || locked}>
            List {fish.name} for sale
          </Button>
        </>
      }
    >
      <div className={styles.sellFish}>
        <FishRow fish={fish} aside={<RarityTag rarity={fish.rarity} />} />
      </div>

      <form
        id={formId}
        className={styles.priceForm}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Field
          label="Price in pearls"
          hint={`Between ${formatNumber(min)} and ${formatNumber(max)} pearls.`}
          error={entered && !valid ? `Enter a whole number between ${formatNumber(min)} and ${formatNumber(max)}.` : undefined}
        >
          <TextInput
            className="num"
            type="number"
            inputMode="numeric"
            min={min}
            max={max}
            step={1}
            value={price}
            onChange={(event) => setPrice(event.target.value)}
            placeholder={String(min)}
            autoFocusInDialog
          />
        </Field>

        <p className={styles.payout} aria-live="polite">
          {valid ? (
            <>
              You receive <Pearls amount={amount - fee} /> after the {rules.market_fee_percent}% market fee.
            </>
          ) : (
            <>You receive the price minus the {rules.market_fee_percent}% market fee.</>
          )}
        </p>
      </form>

      <p className={styles.consequence}>
        While {fish.name} is listed it leaves your tank: no feeding, playing or breeding until it is adopted or you remove the listing. Removing a listing is free.
      </p>
    </Dialog>
  );
}
