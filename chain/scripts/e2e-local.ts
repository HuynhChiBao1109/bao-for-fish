/**
 * End-to-end check of the whole NFT flow: the game API, the contract and two
 * wallets, on a local chain. It plays what a keeper's browser and wallet do:
 *
 *   wallet sign-in → mint voucher → mintWithVoucher → confirm → metadata and
 *   picture → transfer the token to another wallet → ownership check →
 *   the receiver signs in and finds the fish → the token goes back.
 *
 * It needs a local node, and an API with a database of its own whose
 * contract is a fresh BaoFish. Run it twice:
 *
 *   npm run node         (terminal 1, keep it running)
 *   npm run e2e:local    (terminal 2) no API answers yet: the script deploys a
 *                        fresh BaoFish and prints the settings to start the
 *                        API with. Start the API with them.
 *   npm run e2e:local    (terminal 2) the API answers: the script runs the flow.
 *
 * The contract it deploys is not written to deployments/localhost.json, so
 * the instance of `npm run deploy:local` and its record stay as they are.
 *
 * Settings (environment variables):
 *   E2E_API_URL   base URL of the API under test (default http://127.0.0.1:4011/api/v1)
 *
 * Local accounts: #6 is the keeper and #7 the receiver. #1 is the minter, the
 * key the API signs vouchers with. These keys are public: local chain only.
 */
import { network } from "hardhat";

const LOCAL_CHAIN_ID = 31337n;
/** Hardhat's published key of local account #1, the minter of a local deployment. */
const LOCAL_MINTER_KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
/** Like the web client: ask again while the node has not caught up. */
const CONFIRM_ATTEMPTS = 6;
const CONFIRM_PAUSE_MS = 2500;

const api = (process.env.E2E_API_URL?.trim() || "http://127.0.0.1:4011/api/v1").replace(/\/+$/, "");

function fail(message: string): never {
  console.error(`\ne2e-local FAILED: ${message}\n`);
  process.exit(1);
}

function check(condition: boolean, message: string): asserts condition {
  if (!condition) {
    fail(message);
  }
}

let stepNumber = 0;
function step(title: string): void {
  stepNumber++;
  console.log(`\n${stepNumber}. ${title}`);
}

function note(text: string): void {
  console.log(`   ${text}`);
}

// ---------------------------------------------------------------------------
// The API, as the web client sees it
// ---------------------------------------------------------------------------

interface FishChain {
  status: "offchain" | "pending" | "minted";
  token_id: string;
  contract_address: string;
  chain_id: number;
  mint_tx_hash: string;
  minted_at: string | null;
  mint_deadline: string | null;
}
interface Fish {
  id: number;
  name: string;
  genes: string;
  location: string;
  chain: FishChain;
}
interface Snapshot {
  player: { id: number; display_name: string; wallet_address: string; is_guest: boolean };
  fish: Fish[];
}
interface Outcome {
  message: string;
  warnings: string[];
  fish_id: number | null;
}
interface Mutation {
  snapshot: Snapshot;
  outcome: Outcome;
}
interface AuthResult {
  token: string;
  created: boolean;
  snapshot: Snapshot;
}
interface ChainConfig {
  enabled: boolean;
  chain_id: number;
  chain_name: string;
  explorer_url: string;
  contract_address: string;
}
interface MintVoucherResult {
  voucher: { to: string; token_id: string; genes: string; deadline: string };
  signature: string;
  contract_address: string;
  chain_id: number;
}
interface JournalEntry {
  kind: string;
  summary: string;
  fish_id: number | null;
}
interface Envelope<T> {
  success: boolean;
  data?: T;
  error?: { code: string; message: string };
}
interface Reply<T> {
  status: number;
  body: Envelope<T>;
}

async function request<T>(method: string, path: string, token?: string, body?: unknown): Promise<Reply<T>> {
  const headers: Record<string, string> = {};
  if (token !== undefined) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  let response: Response;
  try {
    response = await fetch(`${api}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(40_000),
    });
  } catch (error) {
    fail(`${method} ${path}: the API at ${api} did not answer (${error instanceof Error ? error.message : String(error)}).`);
  }
  const text = await response.text();
  try {
    return { status: response.status, body: JSON.parse(text) as Envelope<T> };
  } catch {
    fail(`${method} ${path}: status ${response.status} with a body that is not JSON: ${text.slice(0, 200)}`);
  }
}

/** A request that must succeed. */
async function ok<T>(method: string, path: string, token?: string, body?: unknown): Promise<T> {
  const reply = await request<T>(method, path, token, body);
  if (!reply.body.success || reply.body.data === undefined) {
    fail(`${method} ${path}: status ${reply.status} ${reply.body.error?.code ?? ""} ${reply.body.error?.message ?? ""}`);
  }
  return reply.body.data;
}

/** A request that must be refused with this status and code. */
async function refused(method: string, path: string, token: string, body: unknown, status: number, code: string): Promise<void> {
  const reply = await request<unknown>(method, path, token, body);
  check(
    reply.status === status && reply.body.error?.code === code,
    `${method} ${path}: status ${reply.status} ${reply.body.error?.code ?? "(success)"}, want ${status} ${code}.`,
  );
  note(`${method} ${path} → ${status} ${code}, as it should be`);
}

function fishOf(snapshot: Snapshot, id: number): Fish | undefined {
  return snapshot.fish.find((fish) => fish.id === id);
}

// ---------------------------------------------------------------------------
// The chain
// ---------------------------------------------------------------------------

const { ethers, networkName } = await network.create();

const { chainId } = await ethers.provider.getNetwork().catch(() => fail("no local node answers. Start one with `npm run node`."));
if (chainId !== LOCAL_CHAIN_ID) {
  fail(`this check only runs on the local chain (id ${LOCAL_CHAIN_ID}), not on chain ${chainId}. Use --network localhost.`);
}
const signers = await ethers.getSigners();
const [admin, minter] = signers;
const keeper = signers[6];
const receiver = signers[7];
if (admin === undefined || minter === undefined || keeper === undefined || receiver === undefined) {
  fail("the local node does not have Hardhat's test accounts.");
}

// ---------------------------------------------------------------------------
// Without an API: deploy a contract for it and say how to start it
// ---------------------------------------------------------------------------

const apiAnswers = await fetch(`${api}/health`, { signal: AbortSignal.timeout(3000) }).then(
  (response) => response.ok,
  () => false,
);

if (!apiAnswers) {
  console.log(`No API answers at ${api}, so this run only prepares one.`);
  const baseURI = `${api}/metadata/fish/`;
  const deployed = await ethers.deployContract("BaoFish", [admin.address, minter.address, baseURI], admin);
  await deployed.waitForDeployment();
  const address = await deployed.getAddress();
  const port = new URL(api).port || "80";

  console.log(`\nDeployed a fresh BaoFish at ${address} on "${networkName}" (chain id ${chainId})`);
  console.log(`  admin     ${admin.address} (local account #0)`);
  console.log(`  minter    ${minter.address} (local account #1)`);
  console.log(`  base URI  ${baseURI}`);
  console.log("  (not written to deployments/localhost.json)");
  console.log("\nStart an API on an EMPTY database with these settings, then run this script again:\n");
  console.log(`  PORT=${port}`);
  console.log(`  PUBLIC_API_URL=${api}`);
  console.log("  POSTGRES_DB=<a new, empty database>");
  console.log(`  CHAIN_ID=${chainId}`);
  console.log("  CHAIN_NAME=Hardhat Local");
  console.log("  CHAIN_CURRENCY=ETH");
  console.log("  CHAIN_EXPLORER_URL=");
  console.log("  CHAIN_PUBLIC_RPC=http://127.0.0.1:8545");
  console.log("  BLOCKCHAIN_RPC=http://127.0.0.1:8545");
  console.log(`  CONTRACT_ADDRESS=${address}`);
  console.log(`  MINTER_PRIVATE_KEY=${LOCAL_MINTER_KEY}   (Hardhat's public test key #1: local chain only)`);
  console.log("\nThe database must be new: a token id is a fish id, and both start at 1.");
  process.exit(0);
}

// ---------------------------------------------------------------------------
// With an API: the flow
// ---------------------------------------------------------------------------

step("The API is set up for minting on this chain");
const chainConfig = await ok<ChainConfig>("GET", "/chain/config");
check(chainConfig.enabled, "GET /chain/config says minting is off. Start the API with BLOCKCHAIN_RPC, CONTRACT_ADDRESS and MINTER_PRIVATE_KEY (run this script without an API to get them).");
check(BigInt(chainConfig.chain_id) === chainId, `the API is set up for chain ${chainConfig.chain_id}, the node is chain ${chainId}.`);
check(ethers.isAddress(chainConfig.contract_address), `contract_address "${chainConfig.contract_address}" is not an address.`);
check((await ethers.provider.getCode(chainConfig.contract_address)) !== "0x", `there is no contract at ${chainConfig.contract_address}. Was the local node restarted?`);
const contract = await ethers.getContractAt("BaoFish", chainConfig.contract_address);
note(`API ${api}`);
note(`BaoFish ${chainConfig.contract_address} on chain ${chainConfig.chain_id} (${chainConfig.chain_name})`);

async function signIn(signer: (typeof signers)[number]): Promise<AuthResult> {
  const challenge = await ok<{ message: string }>("POST", "/auth/nonce", undefined, { wallet_address: signer.address });
  const signature = await signer.signMessage(challenge.message);
  return ok<AuthResult>("POST", "/auth/verify", undefined, { wallet_address: signer.address, signature });
}

step("The keeper signs in with a wallet");
const session = await signIn(keeper);
check(!session.snapshot.player.is_guest, "a wallet sign-in produced a guest.");
check(session.snapshot.player.wallet_address === keeper.address.toLowerCase(), `the keeper's wallet is ${session.snapshot.player.wallet_address}, want ${keeper.address.toLowerCase()}.`);
const fish = session.snapshot.fish.find((candidate) => candidate.chain.status !== "minted");
if (fish === undefined) {
  fail("the keeper has no fish left to mint. This check needs an API on a new database.");
}
const other = session.snapshot.fish.find((candidate) => candidate.id !== fish.id && candidate.chain.status === "offchain");
const tokenId = BigInt(fish.id);
note(`keeper ${keeper.address} is "${session.snapshot.player.display_name}" (${session.created ? "new" : "returning"}), ${session.snapshot.fish.length} fish`);
note(`minting ${fish.name}: fish #${fish.id}, genes ${fish.genes}`);

const taken = await contract.ownerOf(tokenId).then(
  (owner) => owner,
  () => undefined,
);
check(
  taken === undefined,
  `token #${tokenId} already exists on ${chainConfig.contract_address} (owner ${taken}). The contract and the API's database do not belong together: this check needs a fresh contract and a new database.`,
);

step("The server signs a mint voucher");
const voucherPath = `/fish/${fish.id}/mint/voucher`;
const issued = await ok<MintVoucherResult>("POST", voucherPath, session.token);
check(issued.voucher.to === keeper.address.toLowerCase(), `voucher.to is ${issued.voucher.to}, want the keeper's address in lower case.`);
check(issued.voucher.token_id === String(fish.id), `voucher.token_id is ${issued.voucher.token_id}, want ${fish.id}.`);
check(BigInt(issued.voucher.genes) === BigInt(fish.genes), "voucher.genes are not the fish's genes.");
check(issued.contract_address === chainConfig.contract_address && BigInt(issued.chain_id) === chainId, "the voucher is for another contract or chain than GET /chain/config names.");
const voucher = {
  to: issued.voucher.to,
  tokenId: BigInt(issued.voucher.token_id),
  genes: BigInt(issued.voucher.genes),
  deadline: BigInt(issued.voucher.deadline),
};
const latest = await ethers.provider.getBlock("latest");
check(latest !== null && voucher.deadline > BigInt(latest.timestamp), "the voucher's deadline is already behind the chain's clock.");
const pending = fishOf(await ok<Snapshot>("GET", "/bootstrap", session.token), fish.id);
check(pending?.chain.status === "pending" && pending.chain.mint_deadline !== null, `after the voucher the fish is ${pending?.chain.status}, want pending with a mint_deadline.`);
note(`voucher for token #${voucher.tokenId} to ${voucher.to}, valid until ${new Date(Number(voucher.deadline) * 1000).toISOString()}`);
note(`the fish is pending; mint_deadline ${pending.chain.mint_deadline}`);

step("The keeper's wallet sends mintWithVoucher and pays the gas");
const mintTx = await contract.connect(keeper).mintWithVoucher(voucher, issued.signature);
const mintReceipt = await mintTx.wait();
if (mintReceipt === null || mintReceipt.status !== 1) {
  fail("the mint transaction was not mined, or was refused.");
}
note(`tx ${mintReceipt.hash} in block ${mintReceipt.blockNumber}, gas used ${mintReceipt.gasUsed}`);

step("The server verifies the mint on-chain");
const confirmPath = `/fish/${fish.id}/mint/confirm`;
if (other !== undefined) {
  // The hash of a real, successful mint proves nothing about another fish.
  await refused("POST", `/fish/${other.id}/mint/confirm`, session.token, { tx_hash: mintReceipt.hash }, 409, "MINT_MISMATCH");
}
let confirmed: Mutation | undefined;
for (let attempt = 1; attempt <= CONFIRM_ATTEMPTS && confirmed === undefined; attempt++) {
  const reply = await request<Mutation>("POST", confirmPath, session.token, { tx_hash: mintReceipt.hash });
  if (reply.body.success && reply.body.data !== undefined) {
    confirmed = reply.body.data;
  } else if (reply.body.error?.code === "TX_NOT_CONFIRMED" && attempt < CONFIRM_ATTEMPTS) {
    note(`TX_NOT_CONFIRMED (attempt ${attempt}); asking again`);
    await new Promise((resolve) => setTimeout(resolve, CONFIRM_PAUSE_MS));
  } else {
    fail(`POST ${confirmPath}: status ${reply.status} ${reply.body.error?.code ?? ""} ${reply.body.error?.message ?? ""}`);
  }
}
if (confirmed === undefined) {
  fail("the mint was never confirmed.");
}
const minted = fishOf(confirmed.snapshot, fish.id);
check(minted !== undefined, "the minted fish is not in the keeper's snapshot.");
check(
  minted.chain.status === "minted" &&
    minted.chain.token_id === String(fish.id) &&
    minted.chain.mint_tx_hash === mintReceipt.hash &&
    minted.chain.contract_address === chainConfig.contract_address &&
    minted.chain.minted_at !== null &&
    minted.chain.mint_deadline === null,
  `the fish after the confirmation is ${JSON.stringify(minted.chain)}.`,
);
check(confirmed.outcome.fish_id === fish.id, `outcome.fish_id is ${confirmed.outcome.fish_id}, want ${fish.id}.`);
note(`"${confirmed.outcome.message}"`);
check((await contract.ownerOf(tokenId)) === keeper.address, "on-chain, the token does not belong to the keeper.");
check((await contract.genesOf(tokenId)) === voucher.genes, "on-chain, the token carries other genes than the fish.");
note(`ownerOf(${tokenId}) = keeper, genesOf(${tokenId}) = the fish's genes`);
await refused("POST", voucherPath, session.token, undefined, 409, "ALREADY_MINTED");
await refused("POST", "/market/listings", session.token, { fish_id: fish.id, price_pearls: 100 }, 409, "FISH_ON_CHAIN");

step("Wallets and marketplaces can read the token");
const tokenURI = await contract.tokenURI(tokenId);
const metadataURL = `${api}/metadata/fish/${fish.id}`;
if (tokenURI !== metadataURL) {
  note(`note: tokenURI(${tokenId}) is ${tokenURI}; this contract's base URI does not point at ${api}. Reading ${metadataURL} instead.`);
}
const metadataResponse = await fetch(metadataURL, { headers: { Origin: "https://marketplace.example" } });
check(metadataResponse.status === 200, `GET ${metadataURL}: status ${metadataResponse.status}.`);
check(metadataResponse.headers.get("access-control-allow-origin") === "*", "the metadata is not readable from other origins (Access-Control-Allow-Origin must be *).");
check((metadataResponse.headers.get("content-type") ?? "").startsWith("application/json"), "the metadata is not served as JSON.");
const metadata = (await metadataResponse.json()) as {
  success?: boolean;
  name?: string;
  description?: string;
  image?: string;
  external_url?: string;
  attributes?: { trait_type: string; value: string | number }[];
};
check(metadata.success === undefined, "the metadata is wrapped in the API envelope; marketplaces expect the bare ERC-721 JSON.");
check(metadata.name === `${fish.name} #${fish.id}`, `metadata.name is "${metadata.name}", want "${fish.name} #${fish.id}".`);
check(typeof metadata.description === "string" && metadata.description !== "", "metadata.description is empty.");
check(Array.isArray(metadata.attributes) && metadata.attributes.some((attribute) => attribute.trait_type === "Genes"), "metadata.attributes has no Genes.");
const imageURL = `${metadataURL}/image.svg`;
if (metadata.image !== imageURL) {
  note(`note: metadata.image is ${metadata.image}; PUBLIC_API_URL of the API is not ${api}. Reading ${imageURL} instead.`);
}
const imageResponse = await fetch(imageURL, { headers: { Origin: "https://marketplace.example" } });
const image = await imageResponse.text();
check(imageResponse.status === 200 && imageResponse.headers.get("content-type") === "image/svg+xml", `GET ${imageURL}: status ${imageResponse.status}, type ${imageResponse.headers.get("content-type")}.`);
check(imageResponse.headers.get("access-control-allow-origin") === "*", "the picture is not readable from other origins.");
check(image.startsWith("<svg") && image.trimEnd().endsWith("</svg>"), "the picture is not an SVG document.");
note(`tokenURI(${tokenId}) = ${tokenURI}`);
note(`metadata "${metadata.name}", ${metadata.attributes.length} attributes, external_url ${metadata.external_url ?? "(none)"}`);
note(`picture ${image.length} bytes of SVG, cache ${imageResponse.headers.get("cache-control")}`);
if (other !== undefined) {
  const offchain = await fetch(`${api}/metadata/fish/${other.id}`);
  check(offchain.status === 404, `an off-chain fish has token metadata (status ${offchain.status}); only pending and minted fish are NFTs.`);
  note(`GET /metadata/fish/${other.id} (an off-chain fish) → 404, as it should be`);
}

step("The keeper sends the token to another wallet, outside the game");
const transferTx = await contract.connect(keeper).transferFrom(keeper.address, receiver.address, tokenId);
await transferTx.wait();
check((await contract.ownerOf(tokenId)) === receiver.address, "the transfer did not move the token.");
note(`transferFrom(keeper, ${receiver.address}, ${tokenId}) in tx ${transferTx.hash}`);
const unaware = fishOf(await ok<Snapshot>("GET", "/bootstrap", session.token), fish.id);
check(unaware !== undefined, "the game moved the fish before anyone asked it to look at the chain.");
note("the game has not been told: the fish is still in the keeper's tank");

step("The keeper checks on-chain ownership");
const synced = await ok<Mutation>("POST", "/chain/sync", session.token);
check(fishOf(synced.snapshot, fish.id) === undefined, `after the check the fish is still in the keeper's tank: "${synced.outcome.message}" ${JSON.stringify(synced.outcome.warnings)}`);
check(synced.outcome.message.includes(`${fish.name} left your tank`), `the outcome does not say the fish left: "${synced.outcome.message}".`);
note(`"${synced.outcome.message}"`);
const keeperTransfers = await ok<JournalEntry[]>("GET", "/journal?kind=transfer", session.token);
check(keeperTransfers.some((entry) => entry.fish_id === fish.id && entry.summary.includes("left your tank")), "the keeper's logbook has no entry for the transfer.");
note(`logbook: "${keeperTransfers[0]?.summary}"`);

step("The receiver signs in and finds the fish");
const receiverSession = await signIn(receiver);
const arrived = fishOf(receiverSession.snapshot, fish.id);
check(
  arrived !== undefined,
  `${fish.name} is not in the receiver's tank right after signing in. The ownership check at sign-in is best effort; POST /chain/sync is the way to ask again.`,
);
check(arrived.chain.status === "minted" && arrived.chain.token_id === String(fish.id) && arrived.location === "tank", `the fish in the receiver's tank is ${JSON.stringify(arrived.chain)} at ${arrived.location}.`);
note(`receiver ${receiver.address} is "${receiverSession.snapshot.player.display_name}" (${receiverSession.created ? "new" : "returning"}), ${receiverSession.snapshot.fish.length} fish`);
const receiverTransfers = await ok<JournalEntry[]>("GET", "/journal?kind=transfer", receiverSession.token);
check(receiverTransfers.some((entry) => entry.fish_id === fish.id && entry.summary.includes("arrived in your tank")), "the receiver's logbook has no entry for the arrival.");
note(`logbook: "${receiverTransfers[0]?.summary}"`);
await refused("POST", `/fish/${fish.id}/play`, session.token, undefined, 404, "NOT_FOUND");

step("The receiver sends it back; the keeper's check brings it home");
const returnTx = await contract.connect(receiver).transferFrom(receiver.address, keeper.address, tokenId);
await returnTx.wait();
const home = await ok<Mutation>("POST", "/chain/sync", session.token);
check(fishOf(home.snapshot, fish.id) !== undefined, `the fish did not come back: "${home.outcome.message}" ${JSON.stringify(home.outcome.warnings)}`);
check(home.outcome.fish_id === fish.id, `outcome.fish_id is ${home.outcome.fish_id}, want ${fish.id}.`);
note(`"${home.outcome.message}"`);
const receiverAfter = await ok<Mutation>("POST", "/chain/sync", receiverSession.token);
check(fishOf(receiverAfter.snapshot, fish.id) === undefined, "the fish is in both tanks.");
note(`receiver's check: "${receiverAfter.outcome.message}"`);

console.log(`\nOK: ${stepNumber} steps passed. ${fish.name} (token #${tokenId}) was minted, read, sent away, received and sent back.`);
