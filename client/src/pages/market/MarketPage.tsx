import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Tag as PriceTag } from "lucide-react";

import FishPickerDialog from "../../fish/FishPickerDialog";
import PageHeader from "../../shell/PageHeader";
import { useFishList, usePlayer } from "../../state/store";
import { Button, Pearls, Tabs } from "../../ui";
import BrowseListings from "./BrowseListings";
import MyListings from "./MyListings";
import SellDialog from "./SellDialog";
import { sellBlock, sellBlockLabel } from "./marketRules";
import styles from "./market.module.css";

type MarketTab = "browse" | "mine";

export default function MarketPage() {
  const player = usePlayer();
  const fishList = useFishList();
  const [tab, setTab] = useState<MarketTab>("browse");
  const [picking, setPicking] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();

  // The price dialog is driven by the URL so other pages can link to /market?sell={fishId}.
  const sellId = Number(searchParams.get("sell"));
  const sellFish = Number.isInteger(sellId) && sellId > 0 ? fishList.find((fish) => fish.id === sellId) : undefined;

  const setSellParam = (fishId: number | null) => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (fishId === null) next.delete("sell");
        else next.set("sell", String(fishId));
        return next;
      },
      { replace: true },
    );
  };

  const listedCount = fishList.filter((fish) => fish.location === "market").length;
  // Fish that can be sold come first in the picker.
  const pickerFish = [...fishList].sort((a, b) => Number(sellBlock(a, fishList) !== null) - Number(sellBlock(b, fishList) !== null));

  return (
    <>
      <PageHeader
        title="Market"
        lede="Adopt fish from other keepers, or sell your own, for pearls. Fish minted on-chain are not traded here; they are traded from their keeper's wallet."
        actions={
          <>
            <span className={styles.balance}>
              Your pearls
              <Pearls amount={player.pearls} />
            </span>
            <Button variant="primary" icon={<PriceTag size={16} aria-hidden="true" />} onClick={() => setPicking(true)}>
              Sell a fish
            </Button>
          </>
        }
      />

      <div className={styles.tabsRow}>
        <Tabs<MarketTab>
          label="Market sections"
          value={tab}
          onChange={setTab}
          options={[
            { id: "browse", label: "Browse" },
            { id: "mine", label: "My listings", count: listedCount },
          ]}
        />
      </div>

      {tab === "browse" ? <BrowseListings onSell={() => setPicking(true)} /> : <MyListings onSell={() => setPicking(true)} />}

      <FishPickerDialog
        open={picking}
        onClose={() => setPicking(false)}
        title="Choose a fish to sell"
        lede="You set the price in the next step. Nothing is listed yet."
        fish={pickerFish}
        disabledReason={(fish) => {
          const block = sellBlock(fish, fishList);
          return block ? sellBlockLabel[block] : undefined;
        }}
        onPick={(fish) => {
          setPicking(false);
          setSellParam(fish.id);
        }}
        emptyText="You have no fish to sell."
      />

      {sellFish && (
        <SellDialog
          key={sellFish.id}
          fish={sellFish}
          onClose={() => setSellParam(null)}
          onListed={() => {
            setSellParam(null);
            setTab("mine");
          }}
        />
      )}
    </>
  );
}
