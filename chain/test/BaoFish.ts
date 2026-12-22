import { expect } from "chai";
import { network } from "hardhat";

import { MINT_VOUCHER_TYPES, signMintVoucher, voucherDomain, type MintVoucher } from "../lib/voucher.js";

// One in-process blockchain for this file. `loadFixture` rewinds it to the
// freshly deployed state before every test, so tests cannot affect each other.
const { ethers, networkHelpers } = await network.create();

const BASE_URI = "http://localhost:4001/api/v1/metadata/fish/";
const GENES = 0x00112233445566778899aabbccddeeff00112233445566778899aabbccddeeffn;

const DEFAULT_ADMIN_ROLE = ethers.ZeroHash;
const MINTER_ROLE = ethers.id("MINTER_ROLE");

describe("BaoFish", function () {
  async function deployFixture() {
    const [deployer, admin, minter, keeper, relayer, stranger] = await ethers.getSigners();

    const fish = await ethers.deployContract("BaoFish", [admin.address, minter.address, BASE_URI], deployer);
    const address = await fish.getAddress();
    const { chainId } = await ethers.provider.getNetwork();
    const domain = voucherDomain(chainId, address);

    return { fish, address, chainId, domain, deployer, admin, minter, keeper, relayer, stranger };
  }

  /** A voucher that is valid for one hour of chain time. */
  async function makeVoucher(to: string, overrides: Partial<MintVoucher> = {}): Promise<MintVoucher> {
    const now = await networkHelpers.time.latest();
    return { to, tokenId: 1n, genes: GENES, deadline: BigInt(now) + 3600n, ...overrides };
  }

  /** Reads an owner's tokens the way the game server does (ERC721Enumerable). */
  async function tokensOf(fish: Awaited<ReturnType<typeof deployFixture>>["fish"], owner: string) {
    const count = await fish.balanceOf(owner);
    const ids: bigint[] = [];
    for (let i = 0n; i < count; i++) {
      ids.push(await fish.tokenOfOwnerByIndex(owner, i));
    }
    return ids.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  }

  describe("deployment", function () {
    it("sets the collection name and symbol", async function () {
      const { fish } = await networkHelpers.loadFixture(deployFixture);

      expect(await fish.name()).to.equal("Bao for Fish");
      expect(await fish.symbol()).to.equal("BAOFISH");
      expect(await fish.totalSupply()).to.equal(0n);
    });

    it("gives the admin and minter roles to the constructor arguments only", async function () {
      const { fish, deployer, admin, minter } = await networkHelpers.loadFixture(deployFixture);

      expect(await fish.MINTER_ROLE()).to.equal(MINTER_ROLE);
      expect(await fish.hasRole(DEFAULT_ADMIN_ROLE, admin.address)).to.equal(true);
      expect(await fish.hasRole(MINTER_ROLE, minter.address)).to.equal(true);

      // The deployer is just the account that paid for the deployment.
      expect(await fish.hasRole(DEFAULT_ADMIN_ROLE, deployer.address)).to.equal(false);
      expect(await fish.hasRole(MINTER_ROLE, deployer.address)).to.equal(false);
      expect(await fish.hasRole(MINTER_ROLE, admin.address)).to.equal(false);
      expect(await fish.hasRole(DEFAULT_ADMIN_ROLE, minter.address)).to.equal(false);
    });

    it("announces the initial base URI", async function () {
      const { fish } = await networkHelpers.loadFixture(deployFixture);

      await expect(fish.deploymentTransaction()).to.emit(fish, "BaseURIUpdated").withArgs(BASE_URI);
    });

    it("refuses a zero admin or minter address", async function () {
      const { fish, admin, minter } = await networkHelpers.loadFixture(deployFixture);

      await expect(
        ethers.deployContract("BaoFish", [ethers.ZeroAddress, minter.address, BASE_URI]),
      ).to.be.revertedWithCustomError(fish, "ZeroAddress");
      await expect(
        ethers.deployContract("BaoFish", [admin.address, ethers.ZeroAddress, BASE_URI]),
      ).to.be.revertedWithCustomError(fish, "ZeroAddress");
    });

    it("uses the EIP-712 domain BaoFish / 1 / chain id / contract address", async function () {
      const { fish, address, chainId } = await networkHelpers.loadFixture(deployFixture);

      const domain = await fish.eip712Domain();
      expect(domain.name).to.equal("BaoFish");
      expect(domain.version).to.equal("1");
      expect(domain.chainId).to.equal(chainId);
      expect(domain.verifyingContract).to.equal(address);

      expect(await fish.MINT_VOUCHER_TYPEHASH()).to.equal(
        ethers.id("MintVoucher(address to,uint256 tokenId,uint256 genes,uint256 deadline)"),
      );
    });
  });

  describe("mintWithVoucher", function () {
    it("mints the fish to voucher.to and records its genes", async function () {
      const { fish, domain, minter, keeper } = await networkHelpers.loadFixture(deployFixture);
      const voucher = await makeVoucher(keeper.address, { tokenId: 42n });
      const signature = await signMintVoucher(minter, domain, voucher);

      const tx = fish.connect(keeper).mintWithVoucher(voucher, signature);

      await expect(tx).to.emit(fish, "FishMinted").withArgs(keeper.address, 42n, GENES);
      await expect(tx).to.emit(fish, "Transfer").withArgs(ethers.ZeroAddress, keeper.address, 42n);

      expect(await fish.ownerOf(42n)).to.equal(keeper.address);
      expect(await fish.genesOf(42n)).to.equal(GENES);
      expect(await fish.tokenURI(42n)).to.equal(`${BASE_URI}42`);

      // ERC721Enumerable views: this is how the server lists a keeper's fish.
      expect(await fish.totalSupply()).to.equal(1n);
      expect(await fish.tokenByIndex(0n)).to.equal(42n);
      expect(await fish.balanceOf(keeper.address)).to.equal(1n);
      expect(await fish.tokenOfOwnerByIndex(keeper.address, 0n)).to.equal(42n);
    });

    it("lets a third party submit the voucher; the fish still goes to voucher.to", async function () {
      const { fish, domain, minter, keeper, relayer } = await networkHelpers.loadFixture(deployFixture);
      const voucher = await makeVoucher(keeper.address);
      const signature = await signMintVoucher(minter, domain, voucher);

      await expect(fish.connect(relayer).mintWithVoucher(voucher, signature))
        .to.emit(fish, "FishMinted")
        .withArgs(keeper.address, voucher.tokenId, voucher.genes);

      expect(await fish.ownerOf(voucher.tokenId)).to.equal(keeper.address);
      expect(await fish.balanceOf(keeper.address)).to.equal(1n);
      expect(await fish.balanceOf(relayer.address)).to.equal(0n);
    });

    it("hashVoucher returns the digest that ethers computes off-chain", async function () {
      const { fish, domain, keeper } = await networkHelpers.loadFixture(deployFixture);
      const voucher = await makeVoucher(keeper.address);

      const offChain = ethers.TypedDataEncoder.hash(domain, MINT_VOUCHER_TYPES, voucher);

      expect(await fish.hashVoucher(voucher)).to.equal(offChain);
    });

    it("accepts a voucher in the block whose timestamp equals the deadline", async function () {
      const { fish, domain, minter, keeper } = await networkHelpers.loadFixture(deployFixture);
      const voucher = await makeVoucher(keeper.address);
      const signature = await signMintVoucher(minter, domain, voucher);

      await networkHelpers.time.setNextBlockTimestamp(voucher.deadline);
      await fish.connect(keeper).mintWithVoucher(voucher, signature);

      expect(await fish.ownerOf(voucher.tokenId)).to.equal(keeper.address);
    });

    it("rejects a voucher after its deadline", async function () {
      const { fish, domain, minter, keeper } = await networkHelpers.loadFixture(deployFixture);
      const voucher = await makeVoucher(keeper.address);
      const signature = await signMintVoucher(minter, domain, voucher);

      await networkHelpers.time.setNextBlockTimestamp(voucher.deadline + 1n);

      await expect(fish.connect(keeper).mintWithVoucher(voucher, signature)).to.be.revertedWithCustomError(
        fish,
        "VoucherExpired",
      );
      expect(await fish.totalSupply()).to.equal(0n);
    });

    it("rejects a voucher signed by an account without MINTER_ROLE", async function () {
      const { fish, domain, admin, keeper, stranger } = await networkHelpers.loadFixture(deployFixture);
      const voucher = await makeVoucher(keeper.address);

      // Neither a random account, nor the keeper, nor even the admin can sign vouchers.
      for (const signer of [stranger, keeper, admin]) {
        const signature = await signMintVoucher(signer, domain, voucher);
        await expect(fish.connect(keeper).mintWithVoucher(voucher, signature)).to.be.revertedWithCustomError(
          fish,
          "InvalidSigner",
        );
      }
    });

    it("rejects a voucher once the signer's MINTER_ROLE is revoked", async function () {
      const { fish, domain, admin, minter, keeper } = await networkHelpers.loadFixture(deployFixture);

      // Signed while the minter was still trusted...
      const signedBefore = await makeVoucher(keeper.address, { tokenId: 1n });
      const signatureBefore = await signMintVoucher(minter, domain, signedBefore);

      await fish.connect(admin).revokeRole(MINTER_ROLE, minter.address);

      // ...and signed after: both are worthless now.
      const signedAfter = await makeVoucher(keeper.address, { tokenId: 2n });
      const signatureAfter = await signMintVoucher(minter, domain, signedAfter);

      await expect(
        fish.connect(keeper).mintWithVoucher(signedBefore, signatureBefore),
      ).to.be.revertedWithCustomError(fish, "InvalidSigner");
      await expect(
        fish.connect(keeper).mintWithVoucher(signedAfter, signatureAfter),
      ).to.be.revertedWithCustomError(fish, "InvalidSigner");
    });

    it("rejects a voucher whose fields were changed after signing", async function () {
      const { fish, domain, minter, keeper, stranger } = await networkHelpers.loadFixture(deployFixture);
      const voucher = await makeVoucher(keeper.address);
      const signature = await signMintVoucher(minter, domain, voucher);

      const tampered: Record<string, MintVoucher> = {
        genes: { ...voucher, genes: voucher.genes + 1n },
        to: { ...voucher, to: stranger.address },
        tokenId: { ...voucher, tokenId: voucher.tokenId + 1n },
        deadline: { ...voucher, deadline: voucher.deadline + 1n },
      };

      for (const [field, changed] of Object.entries(tampered)) {
        await expect(
          fish.connect(stranger).mintWithVoucher(changed, signature),
          `tampered ${field}`,
        ).to.be.revertedWithCustomError(fish, "InvalidSigner");
      }

      // The untouched voucher still works.
      await fish.connect(keeper).mintWithVoucher(voucher, signature);
      expect(await fish.genesOf(voucher.tokenId)).to.equal(voucher.genes);
    });

    it("rejects malformed signatures", async function () {
      const { fish, domain, minter, keeper } = await networkHelpers.loadFixture(deployFixture);
      const voucher = await makeVoucher(keeper.address);
      const signature = ethers.Signature.from(await signMintVoucher(minter, domain, voucher));

      // secp256k1 curve order: (r, n - s) with the other v is the "mirror" of a valid signature.
      const n = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
      const mirrored = ethers.concat([
        signature.r,
        ethers.toBeHex(n - BigInt(signature.s), 32),
        signature.v === 27 ? "0x1c" : "0x1b",
      ]);
      // What go-ethereum's crypto.Sign returns before 27 is added to the last byte.
      const rawRecoveryId = ethers.concat([signature.r, signature.s, signature.v === 27 ? "0x00" : "0x01"]);

      const malformed: Record<string, string> = {
        empty: "0x",
        "64-byte compact form": signature.compactSerialized,
        "66 bytes": ethers.concat([signature.serialized, "0x00"]),
        "all zeros": "0x" + "00".repeat(65),
        "mirrored (high s)": mirrored,
        "v of 0/1 instead of 27/28": rawRecoveryId,
      };

      for (const [label, bad] of Object.entries(malformed)) {
        await expect(fish.connect(keeper).mintWithVoucher(voucher, bad), label).to.be.revertedWithCustomError(
          fish,
          "InvalidSigner",
        );
      }
    });

    it("rejects malformed signatures even if the zero address were made a minter by mistake", async function () {
      const { fish, admin, keeper } = await networkHelpers.loadFixture(deployFixture);
      const voucher = await makeVoucher(keeper.address);

      // A failed signature recovery yields the zero address; it must never count as a signer.
      await fish.connect(admin).grantRole(MINTER_ROLE, ethers.ZeroAddress);

      for (const bad of ["0x", "0x" + "00".repeat(65), "0x" + "11".repeat(65)]) {
        await expect(fish.connect(keeper).mintWithVoucher(voucher, bad)).to.be.revertedWithCustomError(
          fish,
          "InvalidSigner",
        );
      }
    });

    it("rejects using the same voucher twice", async function () {
      const { fish, domain, minter, keeper, relayer, stranger } = await networkHelpers.loadFixture(deployFixture);
      const voucher = await makeVoucher(keeper.address);
      const signature = await signMintVoucher(minter, domain, voucher);

      await fish.connect(keeper).mintWithVoucher(voucher, signature);

      await expect(fish.connect(keeper).mintWithVoucher(voucher, signature))
        .to.be.revertedWithCustomError(fish, "ERC721InvalidSender")
        .withArgs(ethers.ZeroAddress);
      await expect(fish.connect(relayer).mintWithVoucher(voucher, signature))
        .to.be.revertedWithCustomError(fish, "ERC721InvalidSender")
        .withArgs(ethers.ZeroAddress);

      // Still rejected after the fish has moved to another wallet.
      await fish.connect(keeper).transferFrom(keeper.address, stranger.address, voucher.tokenId);
      await expect(fish.connect(keeper).mintWithVoucher(voucher, signature))
        .to.be.revertedWithCustomError(fish, "ERC721InvalidSender")
        .withArgs(ethers.ZeroAddress);

      expect(await fish.totalSupply()).to.equal(1n);
      expect(await fish.ownerOf(voucher.tokenId)).to.equal(stranger.address);
    });

    it("never mints or re-writes a token id that already exists", async function () {
      const { fish, domain, minter, keeper, stranger } = await networkHelpers.loadFixture(deployFixture);
      const first = await makeVoucher(keeper.address, { tokenId: 7n });
      await fish.connect(keeper).mintWithVoucher(first, await signMintVoucher(minter, domain, first));

      // A second, validly signed voucher for the same fish with other genes and owner.
      const second = await makeVoucher(stranger.address, { tokenId: 7n, genes: 999n });
      await expect(fish.connect(stranger).mintWithVoucher(second, await signMintVoucher(minter, domain, second)))
        .to.be.revertedWithCustomError(fish, "ERC721InvalidSender")
        .withArgs(ethers.ZeroAddress);

      expect(await fish.ownerOf(7n)).to.equal(keeper.address);
      expect(await fish.genesOf(7n)).to.equal(GENES);
    });

    it("rejects a voucher signed for a different chain id", async function () {
      const { fish, address, minter, keeper } = await networkHelpers.loadFixture(deployFixture);
      const voucher = await makeVoucher(keeper.address);

      const amoyDomain = voucherDomain(80002, address);
      const signature = await signMintVoucher(minter, amoyDomain, voucher);

      await expect(fish.connect(keeper).mintWithVoucher(voucher, signature)).to.be.revertedWithCustomError(
        fish,
        "InvalidSigner",
      );
    });

    it("rejects a voucher signed for a different contract address", async function () {
      const { fish, domain, chainId, admin, minter, keeper } = await networkHelpers.loadFixture(deployFixture);

      // A second BaoFish deployment that trusts the very same minter.
      const otherFish = await ethers.deployContract("BaoFish", [admin.address, minter.address, BASE_URI]);
      const otherDomain = voucherDomain(chainId, await otherFish.getAddress());

      const voucher = await makeVoucher(keeper.address);
      const signatureForOther = await signMintVoucher(minter, otherDomain, voucher);
      const signatureForFish = await signMintVoucher(minter, domain, voucher);

      await expect(
        fish.connect(keeper).mintWithVoucher(voucher, signatureForOther),
      ).to.be.revertedWithCustomError(fish, "InvalidSigner");
      await expect(
        otherFish.connect(keeper).mintWithVoucher(voucher, signatureForFish),
      ).to.be.revertedWithCustomError(otherFish, "InvalidSigner");

      // Each signature works on the contract it was made for.
      await fish.connect(keeper).mintWithVoucher(voucher, signatureForFish);
      await otherFish.connect(keeper).mintWithVoucher(voucher, signatureForOther);
    });

    it("rejects a voucher signed with different domain name or version", async function () {
      const { fish, domain, minter, keeper } = await networkHelpers.loadFixture(deployFixture);
      const voucher = await makeVoucher(keeper.address);

      for (const wrongDomain of [
        { ...domain, name: "BaoFishh" },
        { ...domain, version: "2" },
      ]) {
        const signature = await signMintVoucher(minter, wrongDomain, voucher);
        await expect(fish.connect(keeper).mintWithVoucher(voucher, signature)).to.be.revertedWithCustomError(
          fish,
          "InvalidSigner",
        );
      }
    });

    it("refuses to mint to a contract that cannot hold NFTs", async function () {
      const { fish, address, domain, minter, keeper } = await networkHelpers.loadFixture(deployFixture);

      // BaoFish itself does not implement onERC721Received, so it is a handy example.
      const voucher = await makeVoucher(address);
      const signature = await signMintVoucher(minter, domain, voucher);

      await expect(fish.connect(keeper).mintWithVoucher(voucher, signature))
        .to.be.revertedWithCustomError(fish, "ERC721InvalidReceiver")
        .withArgs(address);
      expect(await fish.genesOf(voucher.tokenId)).to.equal(0n);
    });

    it("mints several fish to the same keeper", async function () {
      const { fish, domain, minter, keeper } = await networkHelpers.loadFixture(deployFixture);

      for (const tokenId of [3n, 1n, 2n]) {
        const voucher = await makeVoucher(keeper.address, { tokenId, genes: tokenId * 1000n });
        await fish.connect(keeper).mintWithVoucher(voucher, await signMintVoucher(minter, domain, voucher));
      }

      expect(await tokensOf(fish, keeper.address)).to.deep.equal([1n, 2n, 3n]);
      expect(await fish.genesOf(2n)).to.equal(2000n);
      expect(await fish.totalSupply()).to.equal(3n);
    });
  });

  describe("token URI", function () {
    it("is the base URI followed by the decimal token id", async function () {
      const { fish, domain, minter, keeper } = await networkHelpers.loadFixture(deployFixture);
      const voucher = await makeVoucher(keeper.address, { tokenId: 1234567890n });
      await fish.connect(keeper).mintWithVoucher(voucher, await signMintVoucher(minter, domain, voucher));

      expect(await fish.tokenURI(1234567890n)).to.equal(`${BASE_URI}1234567890`);
    });

    it("reverts for a token that does not exist", async function () {
      const { fish } = await networkHelpers.loadFixture(deployFixture);

      await expect(fish.tokenURI(1n)).to.be.revertedWithCustomError(fish, "ERC721NonexistentToken").withArgs(1n);
      await expect(fish.ownerOf(1n)).to.be.revertedWithCustomError(fish, "ERC721NonexistentToken").withArgs(1n);
      expect(await fish.genesOf(1n)).to.equal(0n);
    });

    it("lets the admin change the base URI for all tokens", async function () {
      const { fish, domain, admin, minter, keeper } = await networkHelpers.loadFixture(deployFixture);
      const voucher = await makeVoucher(keeper.address, { tokenId: 5n });
      await fish.connect(keeper).mintWithVoucher(voucher, await signMintVoucher(minter, domain, voucher));

      const newBase = "https://fish.b4f.site/api/v1/metadata/fish/";
      await expect(fish.connect(admin).setBaseURI(newBase)).to.emit(fish, "BaseURIUpdated").withArgs(newBase);

      expect(await fish.tokenURI(5n)).to.equal(`${newBase}5`);
    });

    it("does not let anyone else change the base URI", async function () {
      const { fish, deployer, minter, keeper } = await networkHelpers.loadFixture(deployFixture);

      for (const account of [deployer, minter, keeper]) {
        await expect(fish.connect(account).setBaseURI("https://evil.example/"))
          .to.be.revertedWithCustomError(fish, "AccessControlUnauthorizedAccount")
          .withArgs(account.address, DEFAULT_ADMIN_ROLE);
      }
    });
  });

  describe("role administration", function () {
    it("lets the admin add a second minter whose vouchers are accepted", async function () {
      const { fish, domain, admin, minter, keeper, stranger } = await networkHelpers.loadFixture(deployFixture);
      const newMinter = stranger;

      await expect(fish.connect(admin).grantRole(MINTER_ROLE, newMinter.address))
        .to.emit(fish, "RoleGranted")
        .withArgs(MINTER_ROLE, newMinter.address, admin.address);

      const fromNew = await makeVoucher(keeper.address, { tokenId: 1n });
      await fish.connect(keeper).mintWithVoucher(fromNew, await signMintVoucher(newMinter, domain, fromNew));

      // The original minter keeps working: rotating keys is grant-new, then revoke-old.
      const fromOld = await makeVoucher(keeper.address, { tokenId: 2n });
      await fish.connect(keeper).mintWithVoucher(fromOld, await signMintVoucher(minter, domain, fromOld));

      expect(await fish.balanceOf(keeper.address)).to.equal(2n);
    });

    it("lets the admin revoke a minter", async function () {
      const { fish, admin, minter } = await networkHelpers.loadFixture(deployFixture);

      await expect(fish.connect(admin).revokeRole(MINTER_ROLE, minter.address))
        .to.emit(fish, "RoleRevoked")
        .withArgs(MINTER_ROLE, minter.address, admin.address);

      expect(await fish.hasRole(MINTER_ROLE, minter.address)).to.equal(false);
    });

    it("does not let non-admins grant or revoke roles", async function () {
      const { fish, minter, keeper, stranger } = await networkHelpers.loadFixture(deployFixture);

      // Being a minter does not allow creating more minters.
      await expect(fish.connect(minter).grantRole(MINTER_ROLE, stranger.address))
        .to.be.revertedWithCustomError(fish, "AccessControlUnauthorizedAccount")
        .withArgs(minter.address, DEFAULT_ADMIN_ROLE);
      await expect(fish.connect(keeper).grantRole(DEFAULT_ADMIN_ROLE, keeper.address))
        .to.be.revertedWithCustomError(fish, "AccessControlUnauthorizedAccount")
        .withArgs(keeper.address, DEFAULT_ADMIN_ROLE);
      await expect(fish.connect(stranger).revokeRole(MINTER_ROLE, minter.address))
        .to.be.revertedWithCustomError(fish, "AccessControlUnauthorizedAccount")
        .withArgs(stranger.address, DEFAULT_ADMIN_ROLE);

      expect(await fish.getRoleAdmin(MINTER_ROLE)).to.equal(DEFAULT_ADMIN_ROLE);
    });

    it("lets a minter give up its own role", async function () {
      const { fish, domain, minter, keeper } = await networkHelpers.loadFixture(deployFixture);

      await fish.connect(minter).renounceRole(MINTER_ROLE, minter.address);

      const voucher = await makeVoucher(keeper.address);
      await expect(
        fish.connect(keeper).mintWithVoucher(voucher, await signMintVoucher(minter, domain, voucher)),
      ).to.be.revertedWithCustomError(fish, "InvalidSigner");
    });

    it("lets the admin hand the admin role to another account", async function () {
      const { fish, admin, stranger } = await networkHelpers.loadFixture(deployFixture);
      const newAdmin = stranger;

      await fish.connect(admin).grantRole(DEFAULT_ADMIN_ROLE, newAdmin.address);
      await fish.connect(admin).renounceRole(DEFAULT_ADMIN_ROLE, admin.address);

      await expect(fish.connect(admin).setBaseURI("https://old-admin.example/"))
        .to.be.revertedWithCustomError(fish, "AccessControlUnauthorizedAccount")
        .withArgs(admin.address, DEFAULT_ADMIN_ROLE);
      await fish.connect(newAdmin).setBaseURI("https://new-admin.example/");
    });
  });

  describe("supportsInterface", function () {
    const interfaces: Record<string, string> = {
      "ERC-165": "0x01ffc9a7",
      "ERC-721": "0x80ac58cd",
      "ERC-721 Metadata": "0x5b5e139f",
      "ERC-721 Enumerable": "0x780e9d63",
      AccessControl: "0x7965db0b",
    };

    for (const [name, interfaceId] of Object.entries(interfaces)) {
      it(`reports support for ${name}`, async function () {
        const { fish } = await networkHelpers.loadFixture(deployFixture);

        expect(await fish.supportsInterface(interfaceId)).to.equal(true);
      });
    }

    it("reports no support for unknown interfaces", async function () {
      const { fish } = await networkHelpers.loadFixture(deployFixture);

      expect(await fish.supportsInterface("0xffffffff")).to.equal(false);
      expect(await fish.supportsInterface("0xd9b67a26")).to.equal(false); // ERC-1155
    });
  });

  describe("transfers", function () {
    it("moves a fish between wallets and keeps the enumeration and genes correct", async function () {
      const { fish, domain, minter, keeper, stranger } = await networkHelpers.loadFixture(deployFixture);
      const newOwner = stranger;

      for (const tokenId of [7n, 8n, 9n]) {
        const voucher = await makeVoucher(keeper.address, { tokenId, genes: GENES + tokenId });
        await fish.connect(keeper).mintWithVoucher(voucher, await signMintVoucher(minter, domain, voucher));
      }

      await expect(fish.connect(keeper).transferFrom(keeper.address, newOwner.address, 8n))
        .to.emit(fish, "Transfer")
        .withArgs(keeper.address, newOwner.address, 8n);

      expect(await fish.ownerOf(8n)).to.equal(newOwner.address);
      expect(await fish.balanceOf(keeper.address)).to.equal(2n);
      expect(await fish.balanceOf(newOwner.address)).to.equal(1n);
      expect(await tokensOf(fish, keeper.address)).to.deep.equal([7n, 9n]);
      expect(await tokensOf(fish, newOwner.address)).to.deep.equal([8n]);
      await expect(fish.tokenOfOwnerByIndex(keeper.address, 2n))
        .to.be.revertedWithCustomError(fish, "ERC721OutOfBoundsIndex")
        .withArgs(keeper.address, 2n);

      // Nothing about the fish itself changed.
      expect(await fish.totalSupply()).to.equal(3n);
      expect(await fish.genesOf(8n)).to.equal(GENES + 8n);
      expect(await fish.tokenURI(8n)).to.equal(`${BASE_URI}8`);
    });

    it("does not let a stranger move someone else's fish", async function () {
      const { fish, domain, minter, keeper, stranger } = await networkHelpers.loadFixture(deployFixture);
      const voucher = await makeVoucher(keeper.address);
      await fish.connect(keeper).mintWithVoucher(voucher, await signMintVoucher(minter, domain, voucher));

      await expect(fish.connect(stranger).transferFrom(keeper.address, stranger.address, voucher.tokenId))
        .to.be.revertedWithCustomError(fish, "ERC721InsufficientApproval")
        .withArgs(stranger.address, voucher.tokenId);
    });
  });
});
