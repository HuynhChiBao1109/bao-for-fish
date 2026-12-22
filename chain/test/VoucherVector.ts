import { readFileSync } from "node:fs";

import { expect } from "chai";
import { network } from "hardhat";

import { MINT_VOUCHER_TYPES, type MintVoucher } from "../lib/voucher.js";

/**
 * The cross-language test vector (fixtures/voucher-vector.json) against the
 * real contract. If this file passes, an off-chain signer that reproduces the
 * fixture is guaranteed to produce vouchers the contract accepts.
 */
const fixture = JSON.parse(readFileSync(new URL("../fixtures/voucher-vector.json", import.meta.url), "utf8"));

// Its own fresh chain: the contract address in the fixture is only reached by
// the very first deployment of account #0. The clock starts at a fixed date so
// the fixture's deadline (the year 2030) is always in the future here.
const { ethers } = await network.create({
  network: "default",
  override: { initialDate: "2026-01-01T00:00:00Z" },
});

const voucher: MintVoucher = {
  to: fixture.voucher.to,
  tokenId: BigInt(fixture.voucher.tokenId),
  genes: BigInt(fixture.voucher.genes),
  deadline: BigInt(fixture.voucher.deadline),
};

describe("voucher test vector (fixtures/voucher-vector.json)", function () {
  async function deploy() {
    const [account0, account1, account2] = await ethers.getSigners();
    // Account #0 with nonce 0: admin = account #0, minter = account #1.
    const fish = await ethers.deployContract("BaoFish", [account0.address, account1.address, "http://localhost/"], account0);
    return { fish, account0, account1, account2 };
  }

  let context: Awaited<ReturnType<typeof deploy>>;

  before(async function () {
    context = await deploy();
  });

  it("uses the fixed inputs agreed with the server team", function () {
    expect(fixture.domain).to.deep.equal({
      name: "BaoFish",
      version: "1",
      chainId: 31337,
      verifyingContract: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
    });
    expect(fixture.voucher).to.deep.equal({
      to: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
      tokenId: "42",
      genes: "0x00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
      deadline: "1900000000",
    });
    expect(fixture.warning).to.match(/PUBLIC TEST KEY/);
  });

  it("is deployed at the fixture's contract address on the fixture's chain", async function () {
    const { fish, account1 } = context;

    expect(await fish.getAddress()).to.equal(fixture.domain.verifyingContract);
    expect((await ethers.provider.getNetwork()).chainId).to.equal(BigInt(fixture.domain.chainId));
    expect(account1.address).to.equal(fixture.signer.address);
  });

  it("the contract's EIP-712 domain hashes to the fixture's domain separator", async function () {
    const { fish } = context;
    const { name, version, chainId, verifyingContract } = await fish.eip712Domain();

    expect(ethers.TypedDataEncoder.hashDomain({ name, version, chainId, verifyingContract })).to.equal(
      fixture.domainSeparator,
    );
  });

  it("the contract's type hash and struct hash match the fixture", async function () {
    const { fish } = context;

    expect(await fish.MINT_VOUCHER_TYPEHASH()).to.equal(fixture.typeHashes.voucher);
    expect(ethers.id(fixture.typeStrings.voucher)).to.equal(fixture.typeHashes.voucher);
    expect(ethers.TypedDataEncoder.from(MINT_VOUCHER_TYPES).hash(voucher)).to.equal(fixture.structHash);
  });

  it("hashVoucher returns the fixture's digest", async function () {
    const { fish } = context;

    expect(await fish.hashVoucher(voucher)).to.equal(fixture.digest);
    expect(
      ethers.keccak256(ethers.concat(["0x1901", fixture.domainSeparator, fixture.structHash])),
    ).to.equal(fixture.digest);
  });

  it("the fixture's signature is 65 bytes (r, s, v) made by account #1", async function () {
    const { account1 } = context;
    const { r, s, v } = fixture.signatureParts;

    expect(ethers.dataLength(fixture.signature)).to.equal(65);
    expect(ethers.concat([r, s, ethers.toBeHex(v, 1)])).to.equal(fixture.signature);
    expect([27, 28]).to.include(v);
    expect(ethers.recoverAddress(fixture.digest, fixture.signature)).to.equal(account1.address);
  });

  it("signing again with the public test key gives the same signature", async function () {
    const signer = new ethers.Wallet(fixture.signer.privateKey);

    expect(signer.address).to.equal(fixture.signer.address);
    expect(await signer.signTypedData(fixture.domain, MINT_VOUCHER_TYPES, voucher)).to.equal(fixture.signature);
  });

  it("mintWithVoucher accepts the fixture's signature", async function () {
    const { fish, account2 } = context;

    await expect(fish.connect(account2).mintWithVoucher(voucher, fixture.signature))
      .to.emit(fish, "FishMinted")
      .withArgs(voucher.to, voucher.tokenId, voucher.genes);

    expect(await fish.ownerOf(voucher.tokenId)).to.equal(voucher.to);
    expect(await fish.genesOf(voucher.tokenId)).to.equal(voucher.genes);
  });
});
