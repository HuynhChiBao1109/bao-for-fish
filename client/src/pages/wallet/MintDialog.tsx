import { useState } from "react";
import type { ReactNode } from "react";
import { ArrowUpRight, Check, Info, X } from "lucide-react";

import { metadataUrl } from "../../api/client";
import type { ChainConfig, Fish } from "../../api/types";
import { explorerTokenUrl, explorerTxUrl } from "../../chain/wallet";
import { FishRow } from "../../fish/FishTile";
import { RarityTag } from "../../fish/tags";
import { shortAddress } from "../../lib/format";
import { useGame, usePlayer } from "../../state/store";
import { Button, Dialog, Spinner } from "../../ui";
import { IDLE_FLOW, isRunning, stepStates, useMintFlow } from "./mintFlow";
import type { MintFlow, MintPhase, StepState } from "./mintFlow";
import { clearPendingTx, readPendingTx } from "./pendingMints";
import styles from "./wallet.module.css";

type MintDialogProps = {
  fish: Fish;
  chain: ChainConfig | null;
  /** Why nothing can be minted right now (guest, chain off, no wallet), or "". */
  blocked: string;
  onClose: () => void;
};

const stateLabel: Record<StepState, string> = {
  waiting: "Waiting",
  active: "In progress",
  done: "Done",
  failed: "Failed",
  stopped: "Not sent",
};

const busyLabel: Partial<Record<MintPhase, string>> = {
  voucher: "Signing the voucher",
  wallet: "Waiting for your wallet",
  confirming: "Waiting for confirmation",
  verifying: "Verifying the mint",
};

/** The mint, as three numbered steps with live state. Mount with `key={fish.id}`. */
export default function MintDialog({ fish, chain, blocked, onClose }: MintDialogProps) {
  const player = usePlayer();
  const notify = useGame((state) => state.notify);
  const stored = useMintFlow((state) => state.flows[fish.id]);
  const start = useMintFlow((state) => state.start);
  const clear = useMintFlow((state) => state.clear);
  // A transaction sent for this fish in an earlier visit, if this browser remembers one.
  const [earlierTx] = useState(() => (fish.chain.status === "pending" ? readPendingTx(fish.id) : ""));

  const flow: MintFlow = stored ?? { ...IDLE_FLOW, txHash: earlierTx };
  const [voucherState, walletState, verifyState] = stepStates(flow);
  const running = isRunning(flow);
  const idle = flow.phase === "idle";
  const done = flow.phase === "done";
  const failed = flow.phase === "failed";
  const resuming = idle && flow.txHash !== "";
  const alreadyMinted = idle && fish.chain.status === "minted";
  const listed = fish.location === "market";
  const reason = blocked || (listed ? `${fish.name} is listed on the market. Remove the listing first, then mint.` : "");

  const name = fish.name;
  const network = chain?.chain_name ?? "the blockchain";
  const currency = chain?.currency_symbol || "the network's currency";
  const tokenId = fish.chain.token_id || flow.tokenId;
  const tokenUrl = chain && tokenId ? explorerTokenUrl(chain, tokenId) : "";
  const txUrl = chain && flow.txHash ? explorerTxUrl(chain, flow.txHash) : "";
  const txLink = flow.txHash ? <TxLink hash={flow.txHash} url={txUrl} /> : null;

  // What step 2 is doing right now, or how it ended.
  let walletLive: ReactNode = null;
  if (flow.phase === "wallet") {
    walletLive = <p>Your wallet is open. Check the details there and confirm.</p>;
  } else if (flow.phase === "confirming") {
    walletLive = <p>Transaction {txLink} was sent. Waiting for the network to confirm it, which can take a minute.</p>;
  } else if (walletState === "stopped") {
    walletLive = <p>You closed the wallet prompt, so nothing was sent and nothing was charged. Try again when you are ready.</p>;
  } else if (walletState === "failed") {
    walletLive = (
      <>
        <p className={styles.stepError}>{flow.error}</p>
        {txLink && <p>A transaction was sent: {txLink}. Look it up before sending another. If it succeeded, verify it instead of paying a second fee.</p>}
      </>
    );
  } else if (walletState === "done" && txLink) {
    walletLive = flow.resumed || resuming ? <p>Transaction {txLink} was sent in an earlier visit.</p> : <p>Transaction {txLink} is confirmed.</p>;
  }

  const close = () => {
    // Never let a sent transaction disappear without a word.
    if (flow.txHash && !done && !idle) {
      notify(
        "info",
        `${name} stays "Mint pending".`,
        running ? "The transaction was sent and keeps going in the background. If it does not finish by itself, choose Finish minting on this page." : "The transaction was sent. Choose Finish minting on this page to have the server verify it.",
      );
    }
    clear(fish.id);
    onClose();
  };

  const startOver = () => {
    clearPendingTx(fish.id);
    start(fish.id, 1);
  };

  let footer: ReactNode;
  if (alreadyMinted || done) {
    footer = (
      <Button variant="primary" onClick={close}>
        Done
      </Button>
    );
  } else if (running) {
    footer = (
      <>
        <Button variant="quiet" onClick={close}>
          Close
        </Button>
        <Button variant="primary" busy>
          {busyLabel[flow.phase] ?? "Minting"}
        </Button>
      </>
    );
  } else if (failed) {
    footer = (
      <>
        <Button variant="quiet" onClick={close}>
          Close
        </Button>
        {flow.failedStep === 2 && flow.txHash && <Button onClick={() => start(fish.id, 3)}>Verify the sent transaction</Button>}
        {flow.failedStep === 3 && flow.resumed && <Button onClick={startOver}>Start over</Button>}
        <Button variant="primary" onClick={() => start(fish.id, flow.failedStep ?? 1)}>
          Try again
        </Button>
      </>
    );
  } else if (resuming) {
    footer = (
      <>
        <Button variant="quiet" onClick={close}>
          Cancel
        </Button>
        <Button onClick={startOver} disabled={Boolean(reason)}>
          Start over
        </Button>
        <Button variant="primary" disabled={Boolean(reason)} onClick={() => start(fish.id, 3, flow.txHash)}>
          Verify the mint
        </Button>
      </>
    );
  } else {
    footer = (
      <>
        <Button variant="quiet" onClick={close}>
          Cancel
        </Button>
        <Button variant="primary" disabled={Boolean(reason)} onClick={() => start(fish.id, 1)}>
          {fish.chain.status === "pending" ? `Finish minting ${name}` : `Mint ${name}`}
        </Button>
      </>
    );
  }

  return (
    <Dialog
      open
      onClose={close}
      width={600}
      title={alreadyMinted || done ? `${name} is on-chain` : `Mint ${name}`}
      lede={
        alreadyMinted || done
          ? undefined
          : `Minting creates a token for ${name} on ${network}. Three steps; you approve one of them in your wallet.`
      }
      footer={footer}
    >
      <div className={styles.mintFish}>
        <FishRow fish={fish} aside={<RarityTag rarity={fish.rarity} />} />
        <p className={styles.dna}>
          DNA <span className="num">{shortGenes(fish.genes)}</span>
          <span> is the value written on-chain</span>
        </p>
      </div>

      <p className="visually-hidden" role="status">
        {done ? `${name} is minted.` : failed ? `Step ${flow.failedStep} did not finish.` : running ? (busyLabel[flow.phase] ?? "") : ""}
      </p>

      {alreadyMinted || done ? (
        <div className={styles.success}>
          <p>
            Token <strong className="num">#{tokenId}</strong>
            {chain ? ` on ${chain.chain_name}` : ""} {done ? "now stands" : "stands"} for {name}
            {player.wallet_address ? (
              <>
                , owned by <span className="num">{shortAddress(player.wallet_address)}</span>
              </>
            ) : null}
            . Its DNA is stored on-chain for good. {name} still lives in your tank: name, level, hunger and health stay in the game.
          </p>
          <ul className={styles.linkList}>
            {tokenUrl && (
              <li>
                <ExternalLink href={tokenUrl}>View the token on the block explorer</ExternalLink>
              </li>
            )}
            {txUrl && (
              <li>
                <ExternalLink href={txUrl}>View the mint transaction</ExternalLink>
              </li>
            )}
            {tokenId && (
              <li>
                <ExternalLink href={metadataUrl(tokenId)}>Open the raw metadata</ExternalLink>
              </li>
            )}
          </ul>
        </div>
      ) : (
        <>
          <ol className={styles.steps}>
            <Step
              index={1}
              state={voucherState}
              title={`The server signs a voucher for ${name}`}
              live={voucherState === "failed" && <p className={styles.stepError}>{flow.error}</p>}
            >
              A voucher is a signed permission slip: it says your address may mint this fish, with this DNA, for a limited time. It is free and nothing goes on-chain yet. {name} is marked "Mint pending".
            </Step>

            <Step
              index={2}
              state={walletState}
              title="Your wallet sends the transaction"
              live={walletLive}
            >
              Your wallet opens and asks you to confirm one transaction on {network}. It costs a small network fee in {currency}, paid from your wallet; your wallet shows the amount before you confirm. If the wallet is on another network, it asks to switch first. Once confirmed, this cannot be undone.
            </Step>

            <Step
              index={3}
              state={verifyState}
              title="The server verifies the mint"
              live={
                verifyState === "failed" && (
                  <>
                    <p className={styles.stepError}>{flow.error}</p>
                    <p>Nothing more needs to be paid. Wait a few seconds and try again.</p>
                  </>
                )
              }
            >
              The game reads the transaction from the blockchain and marks {name} as on-chain. Nothing to sign and nothing to pay.
            </Step>
          </ol>

          {resuming && (
            <div className={styles.notice} data-tone="neutral" role="note">
              <Info size={16} aria-hidden="true" />
              <p>
                This browser already sent a mint transaction for {name}: {txLink}. Verify it to finish. Start over only if the block explorer shows that it failed or it never appears there.
              </p>
            </div>
          )}

          {reason ? (
            <div className={styles.notice} role="note">
              <Info size={16} aria-hidden="true" />
              <p>{reason}</p>
            </div>
          ) : (
            idle && (
              <p className={styles.afterwards}>
                After minting, the blockchain decides who owns {name}, and the token goes to the address you signed in with. A minted fish is no longer sold for pearls on the market; it is traded from your wallet.
              </p>
            )
          )}
        </>
      )}
    </Dialog>
  );
}

type StepProps = {
  index: number;
  state: StepState;
  title: string;
  /** What this step does and what it costs, said before it runs. */
  children: ReactNode;
  /** What is happening right now, or what went wrong. */
  live?: ReactNode;
};

function Step({ index, state, title, children, live }: StepProps) {
  return (
    <li className={styles.step} data-state={state}>
      <span className={`${styles.stepMark} num`} aria-hidden="true">
        {state === "active" ? <Spinner /> : state === "done" ? <Check size={15} /> : state === "failed" ? <X size={15} /> : index}
      </span>
      <div className={styles.stepBody}>
        <div className={styles.stepHead}>
          <h3>{title}</h3>
          <span className={styles.stepState}>{stateLabel[state]}</span>
        </div>
        {/* What a step does matters before it runs; once it is done, only the result stays. */}
        {state !== "done" && <p className={styles.stepText}>{children}</p>}
        {live && <div className={styles.stepLive}>{live}</div>}
      </div>
    </li>
  );
}

function TxLink({ hash, url }: { hash: string; url: string }) {
  const short = `${hash.slice(0, 10)}…${hash.slice(-6)}`;
  if (!url) return <span className="num">{short}</span>;
  return (
    <a href={url} target="_blank" rel="noreferrer" className={`${styles.inlineLink} num`} title={hash}>
      {short}
      <ArrowUpRight size={13} aria-hidden="true" />
    </a>
  );
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={styles.external}>
      {children}
      <ArrowUpRight size={14} aria-hidden="true" />
    </a>
  );
}

function shortGenes(genes: string): string {
  return genes.length > 20 ? `${genes.slice(0, 10)}…${genes.slice(-6)}` : genes;
}
