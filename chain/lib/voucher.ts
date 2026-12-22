/**
 * Shared EIP-712 definitions for BaoFish mint vouchers.
 *
 * The contract, the tests, the scripts and the game server must all agree on
 * these values. If any of them differs (a field name, the order of the fields,
 * the domain name or version), the signature will not match and the contract
 * rejects the voucher with `InvalidSigner`.
 */
import type { Signer, TypedDataDomain, TypedDataField } from "ethers";

/** Must match `EIP712("BaoFish", "1")` in contracts/BaoFish.sol. */
export const DOMAIN_NAME = "BaoFish";
export const DOMAIN_VERSION = "1";

/** The struct the minter signs. Field names, types and order all matter. */
export const MINT_VOUCHER_TYPES: Record<string, TypedDataField[]> = {
  MintVoucher: [
    { name: "to", type: "address" },
    { name: "tokenId", type: "uint256" },
    { name: "genes", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
};

/** The same type, written the way Solidity hashes it. */
export const MINT_VOUCHER_TYPE_STRING =
  "MintVoucher(address to,uint256 tokenId,uint256 genes,uint256 deadline)";

export interface MintVoucher {
  /** Wallet that receives the fish. */
  to: string;
  /** The fish's id in the game database; becomes the NFT token id. */
  tokenId: bigint;
  /** The fish's 256-bit DNA. */
  genes: bigint;
  /** Unix time in seconds; the voucher cannot be used after this moment. */
  deadline: bigint;
}

/**
 * The EIP-712 "domain" ties a signature to one contract on one chain, so a
 * voucher signed for the local test chain can never be used on Polygon.
 */
export function voucherDomain(chainId: bigint | number, verifyingContract: string): TypedDataDomain {
  return {
    name: DOMAIN_NAME,
    version: DOMAIN_VERSION,
    chainId,
    verifyingContract,
  };
}

/** Signs a voucher the way the game server does. Returns 65 bytes: r, s, v (v = 27 or 28). */
export async function signMintVoucher(
  signer: Signer,
  domain: TypedDataDomain,
  voucher: MintVoucher,
): Promise<string> {
  return signer.signTypedData(domain, MINT_VOUCHER_TYPES, voucher);
}
