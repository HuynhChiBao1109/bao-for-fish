import { useSearchParams } from "react-router-dom";
import { RefreshCw } from "lucide-react";

import * as api from "../../api/client";
import PageHeader from "../../shell/PageHeader";
import { useAct, useBusy, useFishList, useGame, usePlayer } from "../../state/store";
import { Button, Panel } from "../../ui";
import ChainFishList from "./ChainFishList";
import ConnectionPanel from "./ConnectionPanel";
import HowItWorks from "./HowItWorks";
import MintDialog from "./MintDialog";
import { useWalletNetwork } from "./useWalletNetwork";
import styles from "./wallet.module.css";

export default function WalletPage() {
  const player = usePlayer();
  const fishList = useFishList();
  const chain = useGame((state) => state.chain);
  const network = useWalletNetwork();
  const [searchParams, setSearchParams] = useSearchParams();

  const chainReady = Boolean(chain?.enabled);

  // One plain reason why nothing can be minted right now, or "".
  let blocked = "";
  if (!chainReady) blocked = "Minting is not switched on for this server.";
  else if (player.is_guest) blocked = "Only a keeper signed in with a wallet can mint. Connect a wallet at the top of this page.";
  else if (!network.present) blocked = "No wallet was found in this browser. Open the game in the browser where your wallet is installed.";

  // Checking ownership happens on the server, so it only needs a wallet keeper and a chain.
  let syncBlocked = "";
  if (!chainReady) syncBlocked = "Not available: minting is not switched on for this server.";
  else if (player.is_guest) syncBlocked = "Connect a wallet first. A guest tank has no tokens to check.";

  // The mint dialog is driven by the URL so other pages can link to /wallet?fish={id}.
  const mintId = Number(searchParams.get("fish"));
  const mintTarget = Number.isInteger(mintId) && mintId > 0 ? fishList.find((fish) => fish.id === mintId) : undefined;

  const setMintParam = (fishId: number | null) => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (fishId === null) next.delete("fish");
        else next.set("fish", String(fishId));
        return next;
      },
      { replace: true },
    );
  };

  return (
    <>
      <PageHeader
        title="Wallet"
        lede={
          player.is_guest
            ? "Connect a wallet to keep your tank under your own address, and mint fish as tokens that your wallet owns. Both are optional: the game plays the same without them."
            : "Your wallet connection, and the fish you can mint as tokens that your wallet owns. Minting is optional: the game plays the same without it."
        }
      />

      <div className={styles.layout}>
        <div className={styles.main}>
          <ConnectionPanel chain={chain} network={network} />
          {/* With the chain off, the notice right above the list already says why. */}
          <ChainFishList chain={chain} blocked={blocked} showReason={chainReady} onMint={setMintParam} />
          <SyncPanel blocked={syncBlocked} />
        </div>
        <HowItWorks chain={chain} />
      </div>

      {mintTarget && <MintDialog key={mintTarget.id} fish={mintTarget} chain={chain} blocked={blocked} onClose={() => setMintParam(null)} />}
    </>
  );
}

function SyncPanel({ blocked }: { blocked: string }) {
  const act = useAct();
  const syncing = useBusy("chain-sync");
  const locked = useBusy();

  return (
    <Panel title="Check ownership" lede="Use this after buying, selling or transferring a Bao fish outside the game. It reads who owns each token from the blockchain and updates your tank to match.">
      <div className={styles.syncRow}>
        <Button icon={<RefreshCw size={15} aria-hidden="true" />} busy={syncing} disabled={Boolean(blocked) || locked} onClick={() => void act("chain-sync", () => api.syncChain())}>
          Check on-chain ownership
        </Button>
        {blocked ? <p className={styles.reason}>{blocked}</p> : <p className={styles.syncNote}>Free. Nothing to sign and nothing to pay.</p>}
      </div>
    </Panel>
  );
}
