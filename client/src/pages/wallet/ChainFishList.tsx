import { ArrowUpRight, Info } from "lucide-react";

import { metadataUrl } from "../../api/client";
import type { ChainConfig, ChainStatus, Fish } from "../../api/types";
import { explorerTokenUrl } from "../../chain/wallet";
import { FishRow } from "../../fish/FishTile";
import { ChainTag } from "../../fish/tags";
import { useFishList } from "../../state/store";
import { Button, EmptyState, Panel } from "../../ui";
import { isRunning, useMintFlow } from "./mintFlow";
import styles from "./wallet.module.css";

type ChainFishListProps = {
  chain: ChainConfig | null;
  /** Why nothing can be minted right now (guest, chain off, no wallet), or "". */
  blocked: string;
  /** Print `blocked` above the list. Off when the page already says it right above. */
  showReason: boolean;
  onMint: (fishId: number) => void;
};

// Fish that wait for the keeper come first, then the ones already on-chain.
const order: Record<ChainStatus, number> = { pending: 0, minted: 1, offchain: 2 };

/** Every fish the keeper owns, with where it stands between the game and the blockchain. */
export default function ChainFishList({ chain, blocked, showReason, onMint }: ChainFishListProps) {
  const fishList = useFishList();
  const flows = useMintFlow((state) => state.flows);

  const sorted = [...fishList].sort((a, b) => order[a.chain.status] - order[b.chain.status]);
  const minted = fishList.filter((fish) => fish.chain.status === "minted").length;

  return (
    <Panel
      title="Your fish on-chain"
      lede="Minting a fish creates a token for it that your wallet owns. Fish you do not mint stay ordinary game fish, and nothing is lost by leaving them that way."
      flush
    >
      {blocked && showReason && (
        <p className={styles.listNotice}>
          <Info size={15} aria-hidden="true" />
          <span>{blocked}</span>
        </p>
      )}

      {sorted.length === 0 ? (
        <EmptyState align="start" title="No fish in your care">
          Fish you hatch or adopt are listed here, each with a Mint button.
        </EmptyState>
      ) : (
        <>
          <p className={styles.listCount}>
            <span className="num">{minted}</span> of <span className="num">{fishList.length}</span> on-chain
          </p>
          <ul className={styles.fishList}>
            {sorted.map((fish) => (
              <ChainFishRow key={fish.id} fish={fish} chain={chain} blocked={blocked} running={isRunning(flows[fish.id])} onMint={() => onMint(fish.id)} />
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}

type ChainFishRowProps = {
  fish: Fish;
  chain: ChainConfig | null;
  blocked: string;
  running: boolean;
  onMint: () => void;
};

function ChainFishRow({ fish, chain, blocked, running, onMint }: ChainFishRowProps) {
  const { status, token_id: tokenId } = fish.chain;
  const listed = fish.location === "market";
  const reason = blocked || (listed ? "Remove its market listing to mint" : "");
  const tokenUrl = chain && tokenId ? explorerTokenUrl(chain, tokenId) : "";

  return (
    <li className={styles.fishRow}>
      <div className={styles.fishCell}>
        <FishRow fish={fish} to={`/fish/${fish.id}`} reason={status !== "minted" && listed ? "Remove its market listing to mint" : undefined} />
      </div>

      {status === "minted" ? (
        <div className={styles.chainCell}>
          <ChainTag status="minted" />
          <span className={`${styles.tokenId} num`}>Token #{tokenId}</span>
          <span className={styles.tokenLinks}>
            {tokenUrl && (
              <a href={tokenUrl} target="_blank" rel="noreferrer" className={styles.external}>
                Explorer
                <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            )}
            {tokenId && (
              <a href={metadataUrl(tokenId)} target="_blank" rel="noreferrer" className={styles.external}>
                Metadata
                <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            )}
          </span>
        </div>
      ) : (
        <div className={styles.chainCell}>
          {status === "pending" ? <ChainTag status="pending" /> : <span className={styles.offchain}>Off-chain</span>}
          {running ? (
            <Button size="sm" onClick={onMint} aria-label={`View minting progress for ${fish.name}`}>
              View progress
            </Button>
          ) : (
            <Button size="sm" disabled={Boolean(reason)} title={reason || undefined} onClick={onMint} aria-label={`${status === "pending" ? "Finish minting" : "Mint"} ${fish.name}`}>
              {status === "pending" ? "Finish minting" : "Mint"}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
