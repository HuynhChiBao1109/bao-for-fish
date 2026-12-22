/**
 * Generates fixtures/voucher-vector.json: one fully worked EIP-712 example.
 *
 * The game server (Go) signs vouchers and this contract (Solidity) checks
 * them, so both must hash a voucher to exactly the same 32 bytes. This script
 * computes every intermediate value for fixed inputs, so that another
 * implementation can be compared against it step by step.
 *
 * Each value is computed twice (by hand and with ethers' EIP-712 encoder) and
 * then checked against the real contract on a throw-away in-process chain.
 * The file is only written when all three agree.
 *
 *   npm run vector
 */
import { strict as assert } from "node:assert";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { config, network } from "hardhat";

import { MINT_VOUCHER_TYPE_STRING, MINT_VOUCHER_TYPES, type MintVoucher } from "../lib/voucher.js";

// ---------------------------------------------------------------------------
// Fixed inputs. Changing any of them changes every output below.
// ---------------------------------------------------------------------------

const DOMAIN = {
  name: "BaoFish",
  version: "1",
  chainId: 31337,
  // Where the first contract deployed by Hardhat account #0 always lands.
  verifyingContract: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
};

const VOUCHER: MintVoucher = {
  to: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
  tokenId: 42n,
  genes: 0x00112233445566778899aabbccddeeff00112233445566778899aabbccddeeffn,
  deadline: 1_900_000_000n,
};

// PUBLIC TEST KEY: Hardhat's well-known account #1. It is printed in the
// Hardhat docs and by every `hardhat node`. Never send real funds to it.
const SIGNER_PRIVATE_KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";

const DOMAIN_TYPE_STRING = "EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)";

// "default" is Hardhat's built-in in-process chain (chain id 31337). Its clock
// is started at a fixed date so that step 4 never depends on today's date.
const { ethers } = await network.create({
  network: "default",
  override: { initialDate: "2026-01-01T00:00:00Z" },
});
const abi = ethers.AbiCoder.defaultAbiCoder();

// ---------------------------------------------------------------------------
// 1. By hand, exactly as EIP-712 defines it.
// ---------------------------------------------------------------------------

// keccak256 of the type strings.
const domainTypeHash = ethers.id(DOMAIN_TYPE_STRING);
const voucherTypeHash = ethers.id(MINT_VOUCHER_TYPE_STRING);

// Domain separator: strings are hashed, everything is padded to 32 bytes.
const domainSeparator = ethers.keccak256(
  abi.encode(
    ["bytes32", "bytes32", "bytes32", "uint256", "address"],
    [domainTypeHash, ethers.id(DOMAIN.name), ethers.id(DOMAIN.version), DOMAIN.chainId, DOMAIN.verifyingContract],
  ),
);

// Struct hash: the type hash followed by the four fields, 32 bytes each.
const structHash = ethers.keccak256(
  abi.encode(
    ["bytes32", "address", "uint256", "uint256", "uint256"],
    [voucherTypeHash, VOUCHER.to, VOUCHER.tokenId, VOUCHER.genes, VOUCHER.deadline],
  ),
);

// Final digest: the two bytes 0x19 0x01, then the two hashes.
const digest = ethers.keccak256(ethers.concat(["0x1901", domainSeparator, structHash]));

// ---------------------------------------------------------------------------
// 2. The same values from ethers' built-in EIP-712 encoder.
// ---------------------------------------------------------------------------

assert.equal(ethers.TypedDataEncoder.hashDomain(DOMAIN), domainSeparator, "domain separator");
assert.equal(ethers.TypedDataEncoder.from(MINT_VOUCHER_TYPES).hash(VOUCHER), structHash, "struct hash");
assert.equal(ethers.TypedDataEncoder.hash(DOMAIN, MINT_VOUCHER_TYPES, VOUCHER), digest, "digest");

// ---------------------------------------------------------------------------
// 3. Sign the digest. ECDSA signing here is deterministic (RFC 6979), so the
//    same key and digest always give the same signature.
// ---------------------------------------------------------------------------

const signer = new ethers.Wallet(SIGNER_PRIVATE_KEY);
const signature = await signer.signTypedData(DOMAIN, MINT_VOUCHER_TYPES, VOUCHER);
const { r, s, v } = ethers.Signature.from(signature);

assert.equal(signer.signingKey.sign(digest).serialized, signature, "signing the digest directly");
assert.equal(ethers.recoverAddress(digest, signature), signer.address, "recovered signer");
assert.equal(ethers.dataLength(signature), 65, "signature length");

// ---------------------------------------------------------------------------
// 4. Ask the real contract. On a fresh chain, account #0's first deployment
//    lands on DOMAIN.verifyingContract, so the on-chain digest must match.
// ---------------------------------------------------------------------------

const [account0, account1, account2] = await ethers.getSigners();
assert.equal(account1.address, signer.address, "Hardhat account #1 is the signer");

const fish = await ethers.deployContract("BaoFish", [account0.address, signer.address, "http://localhost/"], account0);
assert.equal(await fish.getAddress(), DOMAIN.verifyingContract, "contract address");
assert.equal((await ethers.provider.getNetwork()).chainId, BigInt(DOMAIN.chainId), "chain id");

assert.equal(await fish.MINT_VOUCHER_TYPEHASH(), voucherTypeHash, "on-chain type hash");
assert.equal(await fish.hashVoucher(VOUCHER), digest, "on-chain digest");

await (await fish.connect(account2).mintWithVoucher(VOUCHER, signature)).wait();
assert.equal(await fish.ownerOf(VOUCHER.tokenId), VOUCHER.to, "minted owner");

// ---------------------------------------------------------------------------
// 5. Write the fixture.
// ---------------------------------------------------------------------------

const fixture = {
  description:
    "EIP-712 test vector for BaoFish mint vouchers. Any implementation that signs or checks vouchers " +
    "(the Go server, a TypeScript client) must reproduce these exact values from the same inputs.",
  warning:
    "PUBLIC TEST KEY. signer.privateKey is Hardhat's well-known account #1; everyone knows it. " +
    "It must never hold real funds and must never be used as the minter on a real network.",
  generatedBy: "chain/scripts/voucher-vector.ts (npm run vector)",
  encoding:
    "uint256 values are strings so no JSON parser rounds them: tokenId and deadline in decimal, genes as 32-byte hex.",

  domain: DOMAIN,
  typeStrings: {
    domain: DOMAIN_TYPE_STRING,
    voucher: MINT_VOUCHER_TYPE_STRING,
  },
  typeHashes: {
    domain: domainTypeHash,
    voucher: voucherTypeHash,
  },
  voucher: {
    to: VOUCHER.to,
    tokenId: VOUCHER.tokenId.toString(),
    genes: ethers.toBeHex(VOUCHER.genes, 32),
    deadline: VOUCHER.deadline.toString(),
  },
  signer: {
    address: signer.address,
    privateKey: SIGNER_PRIVATE_KEY,
  },

  domainSeparator,
  structHash,
  digest,
  signature,
  signatureParts: { r, s, v },

  howToReproduce: [
    "typeHashes.domain  = keccak256(typeStrings.domain)",
    "typeHashes.voucher = keccak256(typeStrings.voucher)",
    "domainSeparator = keccak256(typeHashes.domain . keccak256(name) . keccak256(version) . uint256(chainId) . address(verifyingContract))",
    "structHash      = keccak256(typeHashes.voucher . address(to) . uint256(tokenId) . uint256(genes) . uint256(deadline))",
    "digest          = keccak256(0x1901 . domainSeparator . structHash)",
    "signature       = r . s . v  (65 bytes) = secp256k1 signature of digest with signer.privateKey",
    "Here '.' joins bytes, and every address / uint256 is left-padded to 32 bytes (Solidity abi.encode).",
    "The contract only accepts v = 27 or 28. Libraries that return a recovery id of 0 or 1 in the last byte " +
      "(for example go-ethereum's crypto.Sign) need 27 added to it.",
  ],
};

const outFile = path.join(config.paths.root, "fixtures", "voucher-vector.json");
mkdirSync(path.dirname(outFile), { recursive: true });
writeFileSync(outFile, `${JSON.stringify(fixture, null, 2)}\n`);

console.log("Wrote fixtures/voucher-vector.json (checked against the contract)");
console.log(`  domainSeparator  ${domainSeparator}`);
console.log(`  structHash       ${structHash}`);
console.log(`  digest           ${digest}`);
console.log(`  signature        ${signature}`);
