/**
 * Everything that talks to the browser wallet (MetaMask and other EIP-1193
 * providers). ethers is imported lazily so keepers who never connect a wallet
 * never download it.
 *
 * The game only asks a wallet for three things:
 *   1. its address                      (connectWallet)
 *   2. a free signature to sign in      (signMessage)
 *   3. one transaction to mint a fish   (mintFish)
 */
import type { ChainConfig, MintVoucherResult } from "../api/types";

type Eip1193Provider = {
  request: (args: { method: string; params?: unknown[] | Record<string, unknown> }) => Promise<unknown>;
  on?: (event: string, handler: (...args: never[]) => void) => void;
  removeListener?: (event: string, handler: (...args: never[]) => void) => void;
};

/** Human-readable ABI: only the parts of BaoFish.sol the client calls. */
export const BAO_FISH_ABI = [
  "function mintWithVoucher((address to, uint256 tokenId, uint256 genes, uint256 deadline) voucher, bytes signature)",
  "function ownerOf(uint256 tokenId) view returns (address)",
  "function genesOf(uint256 tokenId) view returns (uint256)",
  "function tokenURI(uint256 tokenId) view returns (string)",
  "function balanceOf(address owner) view returns (uint256)",
  "event FishMinted(address indexed to, uint256 indexed tokenId, uint256 genes)",
  // Listed so a rejected mint can be explained by name instead of raw bytes.
  "error VoucherExpired()",
  "error InvalidSigner()",
  "error ERC721InvalidSender(address sender)",
  "error ERC721InvalidReceiver(address receiver)",
] as const;

/** Why the contract refused a mint, in the keeper's words. Keys are the contract's error names. */
const MINT_REVERTS: Record<string, string> = {
  VoucherExpired: "The mint permit expired before the transaction went through. Start the mint again to get a fresh one.",
  InvalidSigner: "The contract did not accept the game's signature. The server and the contract are set up for different networks or keys.",
  ERC721InvalidSender: "This fish is already minted. Check on-chain ownership to update your tank.",
  ERC721InvalidReceiver: "This wallet address cannot receive the fish. Use a regular wallet account.",
};

export class WalletError extends Error {
  code: "NO_WALLET" | "REJECTED" | "WRONG_NETWORK" | "FAILED";

  constructor(message: string, code: WalletError["code"]) {
    super(message);
    this.name = "WalletError";
    this.code = code;
  }
}

export function getProvider(): Eip1193Provider | null {
  return (window as Window & { ethereum?: Eip1193Provider }).ethereum ?? null;
}

export function hasWallet(): boolean {
  return getProvider() !== null;
}

function requireProvider(): Eip1193Provider {
  const provider = getProvider();
  if (!provider) {
    throw new WalletError("No wallet found. Install MetaMask, then reload this page.", "NO_WALLET");
  }
  return provider;
}

/** Wallets reject with code 4001 when the person closes the prompt. */
function toWalletError(error: unknown, fallback: string): WalletError {
  if (error instanceof WalletError) return error;
  const raw = error as {
    code?: number | string;
    shortMessage?: string;
    message?: string;
    info?: { error?: { code?: number } };
    revert?: { name?: string } | null;
  };
  const code = raw?.code ?? raw?.info?.error?.code;
  if (code === 4001 || code === "ACTION_REJECTED") {
    return new WalletError("You closed the wallet prompt, so nothing was sent.", "REJECTED");
  }
  const revert = raw?.revert?.name ? MINT_REVERTS[raw.revert.name] : undefined;
  if (revert) return new WalletError(revert, "FAILED");
  if (code === "INSUFFICIENT_FUNDS") {
    return new WalletError("This wallet does not hold enough of the network's coin to pay the fee.", "FAILED");
  }
  return new WalletError(raw?.shortMessage ?? raw?.message ?? fallback, "FAILED");
}

/** Ask the wallet for its address (opens the wallet's connect prompt the first time). */
export async function connectWallet(): Promise<string> {
  const provider = requireProvider();
  try {
    const accounts = (await provider.request({ method: "eth_requestAccounts" })) as string[];
    if (!accounts?.[0]) throw new WalletError("The wallet did not share an address.", "FAILED");
    return accounts[0];
  } catch (error) {
    throw toWalletError(error, "Could not connect the wallet.");
  }
}

/** Addresses the site may already see without prompting. */
export async function connectedAccounts(): Promise<string[]> {
  const provider = getProvider();
  if (!provider) return [];
  try {
    return (await provider.request({ method: "eth_accounts" })) as string[];
  } catch {
    return [];
  }
}

/** Free, off-chain signature (personal_sign). Used to prove wallet ownership at sign-in. */
export async function signMessage(address: string, message: string): Promise<string> {
  const provider = requireProvider();
  try {
    const { BrowserProvider } = await import("ethers");
    const signer = await new BrowserProvider(provider).getSigner(address);
    return await signer.signMessage(message);
  } catch (error) {
    throw toWalletError(error, "Could not sign the message.");
  }
}

export async function currentChainId(): Promise<number | null> {
  const provider = getProvider();
  if (!provider) return null;
  try {
    return Number.parseInt((await provider.request({ method: "eth_chainId" })) as string, 16);
  } catch {
    return null;
  }
}

/** Switch the wallet to the game's network, adding it first if the wallet does not know it. */
export async function ensureChain(config: ChainConfig): Promise<void> {
  const provider = requireProvider();
  const chainIdHex = `0x${config.chain_id.toString(16)}`;
  if ((await currentChainId()) === config.chain_id) return;
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: chainIdHex }] });
  } catch (error) {
    const code = (error as { code?: number })?.code;
    // 4902: the wallet has never heard of this chain.
    if (code !== 4902 || !config.rpc_url) throw toWalletError(error, `Switch your wallet to ${config.chain_name} and try again.`);
    try {
      await provider.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: chainIdHex,
            chainName: config.chain_name,
            nativeCurrency: { name: config.currency_symbol, symbol: config.currency_symbol, decimals: 18 },
            rpcUrls: [config.rpc_url],
            // Wallets reject an empty list here: leave the key out when there is no explorer (a local chain).
            ...(config.explorer_url ? { blockExplorerUrls: [config.explorer_url] } : {}),
          },
        ],
      });
    } catch (addError) {
      throw toWalletError(addError, `Could not add ${config.chain_name} to your wallet.`);
    }
  }
  if ((await currentChainId()) !== config.chain_id) {
    throw new WalletError(`Your wallet is on another network. Switch it to ${config.chain_name}.`, "WRONG_NETWORK");
  }
}

/**
 * Send the mint transaction for a server-signed voucher and wait until it is
 * included in a block. The keeper's wallet pays the gas.
 * `onSubmitted` fires as soon as the wallet has broadcast the transaction.
 * Resolves with the hash of the transaction that was actually mined, which
 * differs from the submitted one when the keeper speeds it up in the wallet.
 */
export async function mintFish(
  config: ChainConfig,
  mint: MintVoucherResult,
  onSubmitted?: (txHash: string) => void,
): Promise<string> {
  const provider = requireProvider();
  await ensureChain(config);
  try {
    const { BrowserProvider, Contract } = await import("ethers");
    const signer = await new BrowserProvider(provider).getSigner();
    const contract = new Contract(mint.contract_address, BAO_FISH_ABI, signer);
    const voucher = {
      to: mint.voucher.to,
      tokenId: BigInt(mint.voucher.token_id),
      genes: BigInt(mint.voucher.genes),
      deadline: BigInt(mint.voucher.deadline),
    };
    const tx = await contract.mintWithVoucher(voucher, mint.signature);
    onSubmitted?.(tx.hash as string);
    const receipt = await waitForMint(tx);
    if (!receipt || receipt.status !== 1) throw new WalletError("The mint transaction was reverted by the network.", "FAILED");
    return receipt.hash;
  } catch (error) {
    throw toWalletError(error, "The mint transaction failed.");
  }
}

interface MinedReceipt {
  hash: string;
  status: number | null;
}

/**
 * Wait for a submitted transaction. A keeper can "speed up" a slow transaction
 * in the wallet: the same call is then mined under a new hash, which ethers
 * reports as a TRANSACTION_REPLACED error carrying the receipt that counts.
 */
async function waitForMint(tx: { wait: () => Promise<MinedReceipt | null> }): Promise<MinedReceipt | null> {
  try {
    return await tx.wait();
  } catch (error) {
    const replaced = error as { code?: string; reason?: string; receipt?: MinedReceipt | null };
    if (replaced?.code !== "TRANSACTION_REPLACED") throw error;
    if (replaced.reason === "repriced" && replaced.receipt) return replaced.receipt;
    throw new WalletError("The mint transaction was cancelled or replaced in the wallet, so nothing was minted.", "FAILED");
  }
}

/** Fire `handler` when the person switches account or network in the wallet. */
export function onWalletChange(handler: () => void): () => void {
  const provider = getProvider();
  if (!provider?.on) return () => undefined;
  provider.on("accountsChanged", handler);
  provider.on("chainChanged", handler);
  return () => {
    provider.removeListener?.("accountsChanged", handler);
    provider.removeListener?.("chainChanged", handler);
  };
}

export function explorerTxUrl(config: ChainConfig, txHash: string): string {
  return config.explorer_url ? `${config.explorer_url}/tx/${txHash}` : "";
}

export function explorerTokenUrl(config: ChainConfig, tokenId: string): string {
  return config.explorer_url && config.contract_address ? `${config.explorer_url}/token/${config.contract_address}?a=${tokenId}` : "";
}

export function explorerAddressUrl(config: ChainConfig, address: string): string {
  return config.explorer_url ? `${config.explorer_url}/address/${address}` : "";
}
