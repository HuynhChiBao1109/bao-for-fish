import { useState } from "react";
import { ArrowUpRight, Check, Copy, Fish, Info, Link2, LogOut, PenLine, Wallet } from "lucide-react";

import type { ChainConfig } from "../../api/types";
import { ensureChain, explorerAddressUrl, WalletError } from "../../chain/wallet";
import { useGame, usePlayer } from "../../state/store";
import { Button, Dialog, IconButton, Panel, Tag } from "../../ui";
import type { WalletNetwork } from "./useWalletNetwork";
import styles from "./wallet.module.css";

type ConnectionPanelProps = {
  chain: ChainConfig | null;
  network: WalletNetwork;
};

/** Who the keeper is signed in as, and whether their wallet is ready to mint. */
export default function ConnectionPanel({ chain, network }: ConnectionPanelProps) {
  const player = usePlayer();
  const chainReady = chain !== null && chain.enabled;

  return (
    <>
      {player.is_guest ? <GuestConnection walletPresent={network.present} /> : <SignedInConnection chain={chainReady ? chain : null} network={network} />}
      {!chainReady && (
        <div className={styles.notice} role="note">
          <Info size={16} aria-hidden="true" />
          <p>
            <strong>Minting is not switched on for this server.</strong> Everything else in the game works without it, and signing in with a wallet still works.
          </p>
        </div>
      )}
    </>
  );
}

function GuestConnection({ walletPresent }: { walletPresent: boolean }) {
  const walletBusy = useGame((state) => state.walletBusy);
  const signIn = useGame((state) => state.signInWithWallet);

  return (
    <Panel title="Connect a wallet" lede="You are keeping a guest tank, which is tied to this browser. Connecting a wallet does three things.">
      <ul className={styles.facts}>
        <li>
          <span className={styles.factIcon} aria-hidden="true">
            <PenLine size={16} />
          </span>
          <div>
            <h3>It proves the wallet is yours</h3>
            <p>Your wallet asks you to sign a short text message. A signature is not a transaction: nothing is sent to the blockchain and it costs nothing.</p>
          </div>
        </li>
        <li>
          <span className={styles.factIcon} aria-hidden="true">
            <Fish size={16} />
          </span>
          <div>
            <h3>Your tank moves to the wallet</h3>
            <p>The fish, pearls and progress of this guest tank are kept under your wallet address, so you can return to them from any browser. If the wallet already keeps a tank, you are signed in to that one instead.</p>
          </div>
        </li>
        <li>
          <span className={styles.factIcon} aria-hidden="true">
            <Link2 size={16} />
          </span>
          <div>
            <h3>It lets you mint</h3>
            <p>Only a keeper signed in with a wallet can mint a fish as a token. Minting is a separate step further down this page, and it stays optional.</p>
          </div>
        </li>
      </ul>

      {walletPresent ? (
        <div className={styles.connectRow}>
          <Button variant="primary" size="lg" icon={<Wallet size={18} aria-hidden="true" />} busy={walletBusy} onClick={() => void signIn()}>
            Connect wallet
          </Button>
          <p>Your wallet opens twice: first to ask which address to share, then to sign the message. Neither step costs anything.</p>
        </div>
      ) : (
        <div className={styles.noWallet}>
          <h3>This browser has no wallet yet</h3>
          <p>
            A wallet is a browser extension or app that holds your address and asks for your approval before anything is signed. You need one, such as MetaMask, to connect. Install it, then reload this page.
          </p>
          <a href="https://metamask.io/download/" target="_blank" rel="noreferrer" className={styles.external}>
            Get MetaMask at metamask.io
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
        </div>
      )}
    </Panel>
  );
}

function SignedInConnection({ chain, network }: { chain: ChainConfig | null; network: WalletNetwork }) {
  const player = usePlayer();
  const signOut = useGame((state) => state.signOut);
  const notify = useGame((state) => state.notify);
  const [copied, setCopied] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);

  const address = player.wallet_address;
  const addressUrl = chain ? explorerAddressUrl(chain, address) : "";
  const contractUrl = chain ? explorerAddressUrl(chain, chain.contract_address) : "";
  const onGameNetwork = chain !== null && network.chainId === chain.chain_id;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      notify("warn", "Could not copy the address.", "Select it and copy it by hand.");
    }
  };

  const switchNetwork = async () => {
    if (!chain) return;
    setSwitching(true);
    try {
      await ensureChain(chain);
    } catch (failure) {
      const rejected = failure instanceof WalletError && failure.code === "REJECTED";
      notify(rejected ? "info" : "bad", rejected ? "The network was not switched." : "Could not switch the network.", rejected ? "You closed the wallet prompt." : failure instanceof Error ? failure.message : undefined);
    } finally {
      setSwitching(false);
      network.recheck();
    }
  };

  return (
    <Panel
      title="Connection"
      lede={`Signed in as ${player.display_name}. Your tank is saved under this wallet address.`}
      aside={
        <Button size="sm" variant="quiet" icon={<LogOut size={14} aria-hidden="true" />} onClick={() => setConfirmingSignOut(true)}>
          Sign out
        </Button>
      }
    >
      <dl className={styles.details}>
        <div>
          <dt>Your address</dt>
          <dd>
            <span className={styles.addressLine}>
              <span className={`${styles.address} num`}>{address}</span>
              <IconButton size="sm" label={copied ? "Address copied" : "Copy address"} onClick={() => void copy()}>
                {copied ? <Check size={15} /> : <Copy size={15} />}
              </IconButton>
            </span>
            <span className="visually-hidden" role="status">
              {copied ? "Address copied" : ""}
            </span>
            {addressUrl && (
              <a href={addressUrl} target="_blank" rel="noreferrer" className={styles.external}>
                View on the block explorer
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            )}
          </dd>
        </div>

        {chain && (
          <div>
            <dt>Network</dt>
            <dd>
              <span className={styles.networkLine}>
                <strong>{chain.chain_name}</strong>
                {!network.present ? (
                  <Tag tone="warn" dot>
                    No wallet found in this browser
                  </Tag>
                ) : !network.checked ? (
                  <Tag>Checking your wallet</Tag>
                ) : onGameNetwork ? (
                  <Tag tone="good" dot>
                    Your wallet is on this network
                  </Tag>
                ) : (
                  <Tag tone="warn" dot>
                    Your wallet is on another network
                  </Tag>
                )}
              </span>
              {!network.present ? (
                <p className={styles.detailNote}>Minting needs the wallet you signed in with. Open the game in the browser where it is installed.</p>
              ) : network.checked && !onGameNetwork ? (
                <>
                  <p className={styles.detailNote}>
                    The game's fish live on {chain.chain_name}. Switching is free: your wallet asks you to confirm it. Minting also offers the switch when needed.
                  </p>
                  <Button size="sm" busy={switching} onClick={() => void switchNetwork()}>
                    Switch to {chain.chain_name}
                  </Button>
                </>
              ) : (
                <p className={styles.detailNote}>The blockchain the game's fish are minted on. Fees there are paid in {chain.currency_symbol}.</p>
              )}
            </dd>
          </div>
        )}

        {chain && chain.contract_address && (
          <div>
            <dt>Fish contract</dt>
            <dd>
              <span className={`${styles.address} num`}>{chain.contract_address}</span>
              <p className={styles.detailNote}>The program on the blockchain that records who owns each minted fish. Check this address before trusting a site that claims to trade Bao fish.</p>
              {contractUrl && (
                <a href={contractUrl} target="_blank" rel="noreferrer" className={styles.external}>
                  View the contract on the block explorer
                  <ArrowUpRight size={14} aria-hidden="true" />
                </a>
              )}
            </dd>
          </div>
        )}
      </dl>

      <Dialog
        open={confirmingSignOut}
        onClose={() => setConfirmingSignOut(false)}
        width={460}
        title="Sign out of this wallet?"
        footer={
          <>
            <Button variant="quiet" onClick={() => setConfirmingSignOut(false)}>
              Stay signed in
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setConfirmingSignOut(false);
                void signOut();
              }}
            >
              Sign out
            </Button>
          </>
        }
      >
        <div className={styles.prose}>
          <p>You go back to a fresh guest tank in this browser.</p>
          <p>The tank you keep with this wallet is not deleted. Connect the same wallet again and you are back in it.</p>
          <p>Fish you minted stay in your wallet whatever you do here.</p>
        </div>
      </Dialog>
    </Panel>
  );
}
