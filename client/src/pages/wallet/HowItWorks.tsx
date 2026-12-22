import type { ChainConfig } from "../../api/types";
import { Panel } from "../../ui";
import styles from "./wallet.module.css";

/** A short, honest explainer for a keeper who has never used a blockchain. */
export default function HowItWorks({ chain }: { chain: ChainConfig | null }) {
  const currency = chain?.enabled && chain.currency_symbol ? chain.currency_symbol : "the network's own currency";

  return (
    <Panel as="aside" title="How it works" className={styles.explainer}>
      <p className={styles.explainerIntro}>
        A fish normally exists only in the game's database. Minting writes a record of it to a blockchain, a public ledger that runs outside the game, as a token (also called an NFT) that your wallet owns.
      </p>

      <div className={styles.split}>
        <div>
          <h3>Recorded on the blockchain</h3>
          <ul>
            <li>Who owns the token</li>
            <li>The fish's DNA: the genes behind its species, colours and pattern</li>
            <li>A link to its metadata, the public description of the fish</li>
          </ul>
        </div>
        <div>
          <h3>Stays in the game</h3>
          <ul>
            <li>Name and level</li>
            <li>Hunger and health</li>
            <li>Everything else that changes from day to day</li>
          </ul>
        </div>
      </div>

      <dl className={styles.answers}>
        <div>
          <dt>Signing in is free</dt>
          <dd>Connecting asks your wallet to sign a text message. That proves the address is yours. It is not a transaction and costs nothing.</dd>
        </div>
        <div>
          <dt>Minting costs a network fee</dt>
          <dd>A mint is one transaction. The network charges a small fee to process it, paid in {currency} from your wallet. Your wallet shows the amount before you confirm, and a mint cannot be undone.</dd>
        </div>
        <div>
          <dt>After minting, the blockchain decides</dt>
          <dd>Whoever holds the token owns the fish. If you sell or transfer it outside the game, check on-chain ownership on this page and your tank follows.</dd>
        </div>
        <div>
          <dt>Your keys stay with you</dt>
          <dd>The game never sees your wallet's private key or secret recovery phrase, and it will never ask for them. Anyone who asks for them is not Bao for Fish.</dd>
        </div>
      </dl>
    </Panel>
  );
}
