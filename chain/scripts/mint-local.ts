/**
 * End-to-end demo of the voucher flow against a running local node:
 * the minter signs a voucher (the game server's job), a different account
 * submits it and pays the gas (the keeper's job), then the result is read
 * back from the chain (how the server later learns who owns which fish).
 *
 *   npm run node           (terminal 1, keep it running)
 *   npm run deploy:local   (terminal 2)
 *   npm run mint:local     (terminal 2, as often as you like)
 *
 * Optional: TOKEN_ID=123 npm run mint:local
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { config, network } from "hardhat";

import { signMintVoucher, voucherDomain, type MintVoucher } from "../lib/voucher.js";

const LOCAL_CHAIN_ID = 31337n;

function fail(message: string): never {
  console.error(`\nmint-local aborted: ${message}\n`);
  process.exit(1);
}

const { ethers, networkName } = await network.create();

const { chainId } = await ethers.provider.getNetwork();
if (chainId !== LOCAL_CHAIN_ID) {
  fail(`this demo only runs on the local chain (id ${LOCAL_CHAIN_ID}), not on chain ${chainId}.`);
}

// 1. Find the contract that `npm run deploy:local` deployed.
const deploymentFile = path.join(config.paths.root, "deployments", `${networkName}.json`);
if (!existsSync(deploymentFile)) {
  fail(`deployments/${networkName}.json not found. Run \`npm run deploy:local\` first.`);
}
const deployment: { address: string } = JSON.parse(readFileSync(deploymentFile, "utf8"));

if ((await ethers.provider.getCode(deployment.address)) === "0x") {
  fail(
    `there is no contract at ${deployment.address}. The local node was probably restarted ` +
      "(it forgets everything). Run `npm run deploy:local` again.",
  );
}

// Local accounts: #1 plays the game server (minter), #2 plays the keeper.
const [, minter, keeper] = await ethers.getSigners();
const fish = await ethers.getContractAt("BaoFish", deployment.address);

if (!(await fish.hasRole(await fish.MINTER_ROLE(), minter.address))) {
  fail(`local account #1 (${minter.address}) is not a minter of ${deployment.address}. Was MINTER_ADDRESS overridden at deploy time?`);
}

// 2. Pick a fish. In the game the id comes from the database; here we take
//    TOKEN_ID or the first id that is still free, and random genes.
//    ERC721Enumerable lets us list every token that exists.
const minted = new Set<bigint>();
const supply = await fish.totalSupply();
for (let index = 0n; index < supply; index++) {
  minted.add(await fish.tokenByIndex(index));
}

let tokenId = 1n;
const requestedId = process.env.TOKEN_ID?.trim();
if (requestedId !== undefined && requestedId !== "") {
  if (!/^\d+$/.test(requestedId)) {
    fail(`TOKEN_ID="${requestedId}" is not a whole number.`);
  }
  tokenId = BigInt(requestedId);
  if (minted.has(tokenId)) {
    fail(`token ${tokenId} is already minted; a fish can only be minted once.`);
  }
} else {
  while (minted.has(tokenId)) {
    tokenId++;
  }
}

const latestBlock = await ethers.provider.getBlock("latest");
if (latestBlock === null) {
  fail("could not read the latest block.");
}

const voucher: MintVoucher = {
  to: keeper.address,
  tokenId,
  genes: ethers.toBigInt(ethers.randomBytes(32)),
  deadline: BigInt(latestBlock.timestamp) + 3600n, // valid for one hour
};

// 3. The minter signs. This is off-chain: no transaction, no gas.
const domain = voucherDomain(chainId, deployment.address);
const signature = await signMintVoucher(minter, domain, voucher);

console.log(`BaoFish at ${deployment.address} on "${networkName}" (chain id ${chainId})`);
console.log("\nVoucher signed off-chain by the minter");
console.log(`  minter     ${minter.address}`);
console.log(`  to         ${voucher.to}`);
console.log(`  tokenId    ${voucher.tokenId}`);
console.log(`  genes      ${ethers.toBeHex(voucher.genes, 32)}`);
console.log(`  deadline   ${voucher.deadline} (${new Date(Number(voucher.deadline) * 1000).toISOString()})`);
console.log(`  digest     ${await fish.hashVoucher(voucher)}`);
console.log(`  signature  ${signature}`);

// 4. The keeper submits the voucher and pays the gas.
const tx = await fish.connect(keeper).mintWithVoucher(voucher, signature);
const receipt = await tx.wait();
if (receipt === null) {
  fail("the mint transaction was not mined.");
}

console.log("\nMinted on-chain by the keeper");
console.log(`  tx         ${receipt.hash}`);
console.log(`  block      ${receipt.blockNumber}`);
console.log(`  gas used   ${receipt.gasUsed}`);

// 5. Read everything back from the chain.
const owner = await fish.ownerOf(tokenId);
const genes = await fish.genesOf(tokenId);

console.log("\nRead back from the chain");
console.log(`  ownerOf(${tokenId})    ${owner}`);
console.log(`  genesOf(${tokenId})    ${ethers.toBeHex(genes, 32)}`);
console.log(`  tokenURI(${tokenId})   ${await fish.tokenURI(tokenId)}`);
console.log(`  balanceOf(keeper)  ${await fish.balanceOf(keeper.address)}`);
console.log(`  totalSupply()      ${await fish.totalSupply()}`);

if (owner !== keeper.address || genes !== voucher.genes) {
  fail("the chain does not show what the voucher promised.");
}
console.log("\nOK: the fish belongs to the keeper and its genes are stored on-chain.");
