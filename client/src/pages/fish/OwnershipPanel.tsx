import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ExternalLink } from "lucide-react";

import type { Fish } from "../../api/types";
import { explorerAddressUrl, explorerTokenUrl, explorerTxUrl } from "../../chain/wallet";
import { chainLabel } from "../../fish/labels";
import { formatDateTime, shortAddress } from "../../lib/format";
import { useGame } from "../../state/store";
import { ButtonLink, Panel, Tag } from "../../ui";
import styles from "./profile.module.css";

/** Where the record of this fish lives: the game database, or a token on the blockchain. */
export default function OwnershipPanel({ fish }: { fish: Fish }) {
  const chain = useGame((state) => state.chain);
  const guest = useGame((state) => state.snapshot?.player.is_guest ?? false);
  const { status, token_id, contract_address, mint_tx_hash, minted_at, chain_id } = fish.chain;
  const wallet = `/wallet?fish=${fish.id}`;

  if (status === "minted") {
    return (
      <Panel title="Ownership" aside={<Tag tone="info">{chainLabel.minted}</Tag>}>
        <p>{fish.name} is an NFT. The blockchain, not the game database, decides which wallet owns it.</p>
        <dl className={styles.chainFacts}>
          <div>
            <dt>Token</dt>
            <dd className="num">
              <Explorer href={chain ? explorerTokenUrl(chain, token_id) : ""}>#{token_id}</Explorer>
            </dd>
          </div>
          <div>
            <dt>Contract</dt>
            <dd className="num" title={contract_address}>
              <Explorer href={chain ? explorerAddressUrl(chain, contract_address) : ""}>{shortAddress(contract_address)}</Explorer>
            </dd>
          </div>
          {/* A mint the game learned about from the chain itself has no recorded transaction. */}
          {mint_tx_hash && (
            <div>
              <dt>Mint transaction</dt>
              <dd className="num" title={mint_tx_hash}>
                <Explorer href={chain ? explorerTxUrl(chain, mint_tx_hash) : ""}>{shortAddress(mint_tx_hash)}</Explorer>
              </dd>
            </div>
          )}
          <div>
            <dt>Network</dt>
            <dd className="num">{chain && chain.chain_id === chain_id ? chain.chain_name : `Chain ${chain_id}`}</dd>
          </div>
          {minted_at && (
            <div>
              <dt>Minted</dt>
              <dd className="num">{formatDateTime(minted_at)}</dd>
            </div>
          )}
        </dl>
      </Panel>
    );
  }

  if (status === "pending") {
    return (
      <Panel title="Ownership" aside={<Tag tone="warn">{chainLabel.pending}</Tag>}>
        <p>A mint was started for {fish.name}, but the transaction has not been confirmed yet. Until it is, the fish stays in the game database.</p>
        {chain?.enabled ? (
          <div className={styles.panelAction}>
            <ButtonLink to={wallet}>Finish minting</ButtonLink>
          </div>
        ) : (
          <p>Minting is switched off on this server right now, so the mint cannot be finished yet.</p>
        )}
      </Panel>
    );
  }

  if (!chain?.enabled) {
    return (
      <Panel title="Ownership" aside={<Tag>{chainLabel.offchain}</Tag>}>
        <p>This fish lives in the game database. Minting is not switched on for this server, so it cannot become an NFT yet.</p>
        <div className={styles.panelAction}>
          <Link to="/wallet">About wallets and minting</Link>
        </div>
      </Panel>
    );
  }

  return (
    <Panel title="Ownership" aside={<Tag>{chainLabel.offchain}</Tag>}>
      <p>
        This fish lives in the game database. Mint it to own it as an NFT in your wallet.
        {guest && " You will be asked to connect a wallet first."}
      </p>
      <div className={styles.panelAction}>
        <ButtonLink to={wallet}>Mint as NFT</ButtonLink>
      </div>
    </Panel>
  );
}

/** Links to the block explorer when the server knows one; plain text otherwise. */
function Explorer({ href, children }: { href: string; children: ReactNode }) {
  if (!href) return <>{children}</>;
  return (
    <a className={styles.external} href={href} target="_blank" rel="noreferrer">
      {children}
      <ExternalLink size={13} aria-hidden="true" />
      <span className="visually-hidden"> (opens the block explorer)</span>
    </a>
  );
}
