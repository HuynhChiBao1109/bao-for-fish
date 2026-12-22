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

  // One plain reason why nothing on this page can be minted or synced, or "".
  let blocked = "";
  if (!chainReady) blocked = "Minting is not switched on for this server.";
  else if (player.is_guest) blocked = "Connect a wallet first. Only a keeper signed in with a wallet can mint.";
  else if (!network.present) blocked = "No wallet was found in this browser. Open the game in the browser where your wallet is installed.";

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
        lede="Connect a wallet to keep your tank under your own address, and mint fish as tokens that your wallet owns. Both are optional: the game plays the same without them."
      />

      <div className={styles.layout}>
        <div className={styles.main}>
          <ConnectionPanel chain={chain} network={network} />
          <ChainFishList chain={chain} blocked={blocked} onMint={setMintParam} />
          <SyncPanel blocked={player.is_guest || !chainReady ? blocked : ""} />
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
    <Panel title="Check ownership" lede="Use this after buying, selling or transferring a Bao fish outside the game. It reads from the blockchain who owns each token and updates your tank to match. It is free.">
      <div className={styles.syncRow}>
        <Button icon={<RefreshCw size={15} aria-hidden="true" />} busy={syncing} disabled={Boolean(blocked) || locked} onClick={() => void act("chain-sync", () => api.syncChain())}>
          Check on-chain ownership
        </Button>
        {blocked && <p className={styles.reason}>{blocked}</p>}
      </div>
    </Panel>
  );
}
