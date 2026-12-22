import type { Fish } from "../../api/types";
import { useCatalog } from "../../state/store";
import { Panel, Tag } from "../../ui";
import LinkButton from "./LinkButton";
import styles from "./profile.module.css";

/** Selling for pearls. Only off-chain fish can be listed on the in-game market. */
export default function MarketPanel({ fish }: { fish: Fish }) {
  const { rules } = useCatalog();
  const listed = fish.location === "market" || fish.listing_id !== null;

  if (listed) {
    return (
      <Panel title="Market" aside={<Tag tone="warn">Listed</Tag>}>
        <p>{fish.name} is listed on the market. Until it sells or you take it back, it cannot be cared for or bred.</p>
        <div className={styles.panelAction}>
          <LinkButton to="/market">Open the market</LinkButton>
        </div>
      </Panel>
    );
  }

  if (fish.chain.status !== "offchain") {
    return (
      <Panel title="Market">
        <p className={styles.quiet}>
          Only off-chain fish can be listed for pearls. {fish.name} {fish.chain.status === "minted" ? "is an NFT" : "is being minted"}, so it stays off the pearl market.
        </p>
      </Panel>
    );
  }

  return (
    <Panel title="Market">
      <p>
        Offer {fish.name} to other keepers for pearls. The market keeps <span className="num">{rules.market_fee_percent}%</span> of the sale.
      </p>
      <div className={styles.panelAction}>
        <LinkButton to={`/market?sell=${fish.id}`}>List on the market</LinkButton>
      </div>
    </Panel>
  );
}
