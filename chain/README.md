# Bao for Fish: the on-chain part

A small, self-contained [Hardhat](https://hardhat.org) workspace with one smart contract,
`BaoFish`, its tests and its deploy scripts. Nothing here depends on `client/` or `server/`.

## What the contract does

1. `BaoFish` is an ERC-721 collection: every token is one fish, and the token id is the fish's id in the game database.
2. Fish are born and raised in the game (off-chain); a fish only gets on-chain when its keeper decides to mint it.
3. Nobody can mint freely: the contract only mints when it is shown a **voucher** for that exact fish, signed by the game server's key (the *minter*).
4. At mint time the fish's 256-bit DNA (`genes`) is written on-chain and can never be changed afterwards.
5. The contract can list who owns which fish (`balanceOf`, `tokenOfOwnerByIndex`, `ownerOf`), so the server reads ownership straight from the chain without an event indexer.

## The voucher flow ("lazy minting")

1. A keeper signs in to the game with a wallet and asks to mint fish `42`.
2. The server builds a voucher `{ to: keeper's wallet, tokenId: 42, genes, deadline }` and signs it with the minter key. This is an off-chain [EIP-712](https://eips.ethereum.org/EIPS/eip-712) signature: no transaction, no gas.
3. The keeper's wallet sends `mintWithVoucher(voucher, signature)` to the contract and pays the gas.
4. The contract checks that the deadline has not passed, that the signature was made by an account with `MINTER_ROLE` for this contract on this chain, and that fish `42` does not exist yet.
5. The contract stores `genesOf[42]`, mints token `42` to `voucher.to` and emits `FishMinted`.
6. The server sees the new owner by reading the contract.

Anyone may send the transaction in step 3 (later, a relayer could pay the gas), but the fish always goes to `voucher.to`.
A voucher works once: the token id is the replay protection.

## Setup

Requires Node.js 22.13 or newer.

```bash
cd chain
npm install
```

## Commands

| Command | What it does |
| --- | --- |
| `npm run compile` | Compiles `contracts/BaoFish.sol` (output in `artifacts/`, TypeScript types in `types/`). |
| `npm test` | Runs all tests on a temporary in-process chain. |
| `npm run typecheck` | Compiles, then type-checks the scripts and tests. |
| `npm run node` | Starts a local chain at `http://127.0.0.1:8545` (chain id `31337`). Keep it running. |
| `npm run deploy:local` | Deploys to the local chain and writes `deployments/localhost.json`. |
| `npm run mint:local` | Demo on the local chain: signs a voucher, mints it from another account, prints owner, genes and token URI. |
| `npm run e2e:local` | Checks the whole flow through the game API on the local chain: wallet sign-in, mint, metadata, transfer, ownership check. Needs an API of its own on `:4011`; run without one, it deploys a fresh contract for it (not recorded in `deployments/`) and prints the settings. See the header of `scripts/e2e-local.ts`. |
| `npm run deploy:amoy` | Deploys to the Polygon Amoy testnet and writes `deployments/amoy.json`. |
| `npm run export-abi` | Writes the contract ABI to `abi/BaoFish.json`. Run it after changing the contract. |
| `npm run vector` | Regenerates `fixtures/voucher-vector.json`. |

Compiling prints five warnings about `"error" will be promoted to keyword` from OpenZeppelin's
`ECDSA.sol`. They are about a future Solidity version, come from the library and are harmless.

## Try the whole flow locally

```bash
npm run node            # terminal 1: leave it running
npm run deploy:local    # terminal 2
npm run mint:local      # terminal 2: repeat as often as you like
```

`deploy:local` prints the address (the first deployment on a fresh local chain is always
`0x5FbDB2315678afecb367f032d93F642f64180aa3`), and `mint:local` ends like this:

```text
Read back from the chain
  ownerOf(1)    0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC
  genesOf(1)    0x3fd265242ad2a00deb0828d1a4912bc0243a35fd08d5311c2fcc1b71b835d4fd
  tokenURI(1)   http://localhost:4001/api/v1/metadata/fish/1

OK: the fish belongs to the keeper and its genes are stored on-chain.
```

Good to know:

- The local chain forgets everything when it stops. After restarting `npm run node`, run `npm run deploy:local` again.
- The accounts and private keys printed by `npm run node` are public test keys that everyone knows. Never use them on a real network.
- Locally, account #0 deploys and is the admin, and account #1 is the minter. To let the game server sign vouchers for the local chain, either give it account #1's key, or deploy with `MINTER_ADDRESS=<address of the server's key>` (see "Connect the app").

## Connect the app

After any deployment, copy the printed address into the server's configuration (`server/.env`, or the
environment that `docker-compose.yml` passes to the backend). The server must point at the same network as the contract:

| Server variable | Local chain | Polygon Amoy |
| --- | --- | --- |
| `CONTRACT_ADDRESS` | address printed by `npm run deploy:local` | address printed by `npm run deploy:amoy` |
| `CHAIN_ID` | `31337` | `80002` |
| `BLOCKCHAIN_RPC` | `http://127.0.0.1:8545` | your Amoy RPC URL |
| `MINTER_PRIVATE_KEY` | private key of local account #1 (a public test key, printed by `npm run node`) | the private key whose address you deployed with as `MINTER_ADDRESS` |

The web client asks the server for the chain id and contract address (`GET /api/v1/chain/config`), so it follows the server automatically and needs no chain settings of its own.

The address is also saved in `deployments/<network>.json` together with the chain id, block, admin, minter and base URI.
Anything that talks to the contract uses `abi/BaoFish.json`.

## Deploy to Polygon Amoy (testnet)

1. Create a **new** wallet account just for deploying (for example in MetaMask). Do not use a wallet that holds real funds.
2. Get free test POL for it from the official faucet: <https://faucet.polygon.technology/> (choose Amoy and POL). Deploying needs about 2,000,000 gas, a mint about 180,000.
3. Copy `.env.example` to `.env` and fill in:

   | Variable | Meaning |
   | --- | --- |
   | `AMOY_RPC_URL` | JSON-RPC endpoint of Amoy (a public one is pre-filled). |
   | `DEPLOYER_PRIVATE_KEY` | Private key of the deploy account from step 1 (`0x` + 64 hex characters). |
   | `MINTER_ADDRESS` | **Address** of the key the game server signs vouchers with. Required. |
   | `ADMIN_ADDRESS` | Optional. Who may manage roles and the base URI. Default: the deployer. |
   | `BASE_TOKEN_URI` | Optional. Public metadata URL prefix ending in `/`, for example `https://your-api/api/v1/metadata/fish/`. |

4. Run `npm run deploy:amoy`. It prints the contract address and writes `deployments/amoy.json`; commit that file.
5. Fill in the app configuration as shown in "Connect the app" and look at the contract on <https://amoy.polygonscan.com>.

The script stops before sending any transaction if `MINTER_ADDRESS` is missing, an address is mistyped or the deploy account has no funds.

`.env` is git-ignored; keep it that way. Hardhat can also keep the key encrypted instead of in `.env`:
`npx hardhat keystore set DEPLOYER_PRIVATE_KEY` (then delete that line from `.env`; Hardhat asks for a password when it needs the key).

Optional: publish the source code so explorers can show it, with
`npx hardhat verify sourcify --network amoy <address> <admin> <minter> <baseURI>` (the same three values used at deployment).

## Contract reference

| Function | Who may call it | What it does |
| --- | --- | --- |
| `mintWithVoucher(voucher, signature)` | anyone | Mints the fish in the voucher to `voucher.to`. |
| `hashVoucher(voucher)` | anyone (read-only) | Returns the 32-byte EIP-712 digest a minter must sign. |
| `genesOf(tokenId)` | anyone (read-only) | The fish's DNA; `0` if the token does not exist. |
| `tokenURI(tokenId)` | anyone (read-only) | Base URI followed by the token id, for example `.../fish/42`. |
| `setBaseURI(newBaseURI)` | admin | Changes the metadata URL prefix for all tokens. |
| `grantRole` / `revokeRole(MINTER_ROLE, account)` | admin | Adds or removes a voucher-signing key. |

Plus everything standard from ERC-721 and ERC721Enumerable (`ownerOf`, `balanceOf`, `tokenOfOwnerByIndex`, `totalSupply`, `transferFrom`, ...).

Why `mintWithVoucher` can fail:

| Error | Meaning |
| --- | --- |
| `VoucherExpired()` | The block time is later than `voucher.deadline`. Ask the server for a new voucher. |
| `InvalidSigner()` | The signature is malformed, or not made by a current minter for exactly this voucher, contract and chain. |
| `ERC721InvalidSender(address(0))` | This fish is already minted (a voucher cannot be used twice). |
| `ERC721InvalidReceiver(to)` | `voucher.to` is the zero address or a contract that cannot hold NFTs. |

Roles: the **admin** (`DEFAULT_ADMIN_ROLE`) manages roles and the base URI; the **minter** (`MINTER_ROLE`) can only sign vouchers.
To replace a leaked minter key, the admin grants the role to a new address and revokes the old one; vouchers signed by the old key stop working immediately.
Keep voucher deadlines short (minutes): an unused voucher stays valid until its deadline.

## The signature format (for the server team)

The voucher is EIP-712 typed data:

- Domain: `name = "BaoFish"`, `version = "1"`, `chainId`, `verifyingContract` = the contract address.
- Type: `MintVoucher(address to,uint256 tokenId,uint256 genes,uint256 deadline)`.
- Signature: 65 bytes, `r` then `s` then `v`, with `v` equal to 27 or 28.

`fixtures/voucher-vector.json` is a fully worked example with fixed inputs: domain separator, struct hash, final digest and signature.
An implementation in any language is correct when it reproduces those values; `test/VoucherVector.ts` proves the contract agrees with them.
The fixture uses a **public test key** that must never hold real funds.
With go-ethereum, `crypto.Sign` returns `v` as 0 or 1: add 27 to the last byte.

## Layout

```text
contracts/BaoFish.sol         the contract
test/BaoFish.ts               behaviour tests
test/VoucherVector.ts         the fixture checked against the contract
lib/voucher.ts                EIP-712 types and a signing helper shared by tests and scripts
scripts/deploy.ts             deploy + write deployments/<network>.json
scripts/mint-local.ts         local end-to-end demo
scripts/export-abi.ts         write abi/BaoFish.json
scripts/voucher-vector.ts     write fixtures/voucher-vector.json
abi/BaoFish.json              generated ABI (committed)
fixtures/voucher-vector.json  generated test vector (committed)
deployments/                  one JSON file per network (amoy.json is committed, localhost.json is not)
hardhat.config.ts             compiler and network settings
```
