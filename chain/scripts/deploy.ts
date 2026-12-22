/**
 * Deploys BaoFish and records where it lives in deployments/<network>.json.
 *
 *   npm run deploy:local     (needs `npm run node` running in another terminal)
 *   npm run deploy:amoy      (needs AMOY_RPC_URL, DEPLOYER_PRIVATE_KEY and MINTER_ADDRESS)
 *
 * Optional environment variables (see .env.example):
 *   ADMIN_ADDRESS   who may manage roles and the base URI   (default: the deployer)
 *   MINTER_ADDRESS  the address of the server's voucher key (default on a local chain: account #1)
 *   BASE_TOKEN_URI  prefix of every token's metadata URL    (default: the local API)
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { config, network } from "hardhat";

const DEFAULT_BASE_TOKEN_URI = "http://localhost:4001/api/v1/metadata/fish/";
const LOCAL_CHAIN_ID = 31337n;

/** Stops the script with a readable message instead of a stack trace. */
function fail(message: string): never {
  console.error(`\nDeployment aborted: ${message}\n`);
  process.exit(1);
}

const { ethers, networkName, networkConfig } = await network.create();

const { chainId } = await ethers.provider.getNetwork();
const isLocal = chainId === LOCAL_CHAIN_ID;

/** Reads an optional address from the environment and validates it. */
function addressFromEnv(name: string): string | undefined {
  const value = process.env[name]?.trim();
  if (value === undefined || value === "") {
    return undefined;
  }
  if (!ethers.isAddress(value) || ethers.getAddress(value) === ethers.ZeroAddress) {
    fail(
      `${name}="${value}" is not a valid, non-zero address. Check for typos: the mix of ` +
        "upper- and lower-case letters in an address is a checksum, so copy it exactly.",
    );
  }
  return ethers.getAddress(value);
}

const [deployer, secondLocalAccount] = await ethers.getSigners();
if (deployer === undefined) {
  fail(`no account to deploy from on "${networkName}". Set DEPLOYER_PRIVATE_KEY in chain/.env.`);
}

const admin = addressFromEnv("ADMIN_ADDRESS") ?? deployer.address;

let minter = addressFromEnv("MINTER_ADDRESS");
if (minter === undefined) {
  if (!isLocal || secondLocalAccount === undefined) {
    fail(
      "MINTER_ADDRESS is required on a real network. It is the public address of the key " +
        "the game server signs vouchers with (never the private key itself).",
    );
  }
  minter = secondLocalAccount.address;
}

const baseURI = process.env.BASE_TOKEN_URI?.trim() || DEFAULT_BASE_TOKEN_URI;

const balance = await ethers.provider.getBalance(deployer.address);

console.log(`Deploying BaoFish to "${networkName}" (chain id ${chainId})`);
console.log(`  deployer  ${deployer.address} (balance ${ethers.formatEther(balance)})`);
console.log(`  admin     ${admin}`);
console.log(`  minter    ${minter}`);
console.log(`  base URI  ${baseURI}`);

if (balance === 0n) {
  fail(`the deployer ${deployer.address} has no funds to pay for gas on "${networkName}".`);
}
if (!isLocal) {
  if (minter === admin) {
    console.warn("  note: admin and minter are the same address. Separate keys are safer: the minter key lives on a server.");
  }
  if (baseURI.includes("localhost") || baseURI.includes("127.0.0.1")) {
    console.warn("  note: the base URI points at localhost, so wallets cannot load metadata. Fix it later with setBaseURI.");
  }
}

const fish = await ethers.deployContract("BaoFish", [admin, minter, baseURI], deployer);
const receipt = await fish.deploymentTransaction()?.wait();
if (receipt === null || receipt === undefined) {
  fail("the deployment transaction was not mined.");
}
const address = await fish.getAddress();

console.log(`\nBaoFish deployed at ${address} (block ${receipt.blockNumber}, gas used ${receipt.gasUsed})`);

if (networkConfig.type === "edr-simulated") {
  // No --network flag: Hardhat used a temporary in-process chain that is gone
  // as soon as this script exits. Useful as a dry run, nothing to record.
  console.log("\nThis was a dry run on a temporary in-process chain; nothing was saved.");
  console.log("Use `npm run deploy:local` or `npm run deploy:amoy` for a deployment that lasts.");
} else {
  const record = {
    network: networkName,
    chainId: Number(chainId),
    address,
    block: receipt.blockNumber,
    txHash: receipt.hash,
    deployer: deployer.address,
    admin,
    minter,
    baseURI,
  };

  const outFile = path.join(config.paths.root, "deployments", `${networkName}.json`);
  mkdirSync(path.dirname(outFile), { recursive: true });
  writeFileSync(outFile, `${JSON.stringify(record, null, 2)}\n`);

  console.log(`Saved deployments/${networkName}.json`);
  console.log(`\nNext, tell the app where the contract is (chain id ${chainId}):`);
  console.log(`  server/.env   CONTRACT_ADDRESS=${address}`);
  console.log("  (the web client reads the address from the server: GET /api/v1/chain/config)");
}
