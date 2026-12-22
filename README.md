<div align="center">

# BAO for Fish

### Your little ocean, alive with wonder.

A fish-keeping game where every fish has a personality of its own, and the ones you love can be yours on-chain.

[Play at fish.b4f.site](https://fish.b4f.site)

</div>

<br />

<p align="center">
  <img src="./client/src/assets/bao-fish-hero.png" alt="A whimsical fish swimming through a glowing coral aquarium" width="100%" />
</p>

## What it is

**Bao for Fish** is a game about keeping a small aquarium well. The tank is a real little ecosystem: fish get hungry, water slowly turns, the filter clogs, fry grow up. Look after it and your fish thrive, pair up and fill the hatchery. Any fish you love can be minted as an NFT that lives in your own wallet.

Nothing ever dies. A neglected tank gets cloudy and its fish get sick, and good care always brings them back.

You start as a guest with a stocked tank. No wallet, no sign-up and no payment are needed to play.

## A look inside

<p align="center">
  <img src="./docs/screenshots/tank.png" alt="The Tank page: six fish swimming at different depths in a lit 3D aquarium, with the selected fish's condition and feeding controls beside it" width="100%" />
</p>

<table>
  <tr>
    <td width="52%"><img src="./docs/screenshots/fish-profile.png" alt="A fish profile: condition meters, care actions and the species care sheet, with an On-chain tag" /></td>
    <td width="15%"><img src="./docs/screenshots/tank-mobile.png" alt="The Tank page on a phone" /></td>
    <td width="33%"><img src="./docs/screenshots/nft-token.png" alt="The picture of a minted fish, as wallets and marketplaces show it" /></td>
  </tr>
  <tr>
    <td>A fish profile. Cloud has been minted, so it carries the On-chain tag.</td>
    <td>The same tank on a phone.</td>
    <td>The token picture the API draws for a minted fish.</td>
  </tr>
</table>

The interface is a dim room with one lit tank. Everything around the aquarium is matte deep-water teal and stays quiet; only the water and the fish glow. The tank is a real glass box drawn in 3D behind the page: move the pointer, or a finger, and you look around inside it as if through a window, past plants and ornaments to the fish swimming at different depths. A browser without 3D graphics gets the same tank as a flat picture. Colour is kept for information: tide for what you can act on, seagrass for healthy, lamp-yellow for caution and pearls, coral for danger. Water readings look like the test strips a keeper holds up to the light.

## What a keeper does

| Every day | Every week | Over time |
| --- | --- | --- |
| Feed the fish, play with them, and tick off the day's tasks. | Test the water, change part of it, rinse the filter, restock food and medicine. | Raise fry to adults, breed pairs, hatch eggs, and move up to a bigger tank. |
| Spot a sick fish early and move it to quarantine for treatment. | Tune the heater, air pump and light to what your species need. | Trade fish for pearls at the market, and mint favourites on-chain. |

| Page | What it is for |
| --- | --- |
| Tank | The living aquarium, with the care that is due right now. |
| Fish | Every fish you keep: condition, care sheet, family, history, ownership. |
| Water | Test-strip readings, their history, equipment and water changes. |
| Hatchery | Pair two adults, preview the offspring, incubate and hatch eggs. |
| Supplies | Food, medicine, equipment, plants, toys and eggs, bought with pearls. |
| Market | Buy and sell fish with other keepers for pearls. |
| Logbook | Daily tasks, the journal of everything that happened, achievements, stats. |
| Wallet | Sign in with a wallet, mint fish as NFTs, check on-chain ownership. |

## The game underneath

The rules live on the server, so the tank keeps living while you are away and nobody can edit their way to a healthy fish.

- **Water.** Seven readings: temperature, pH, ammonia, nitrite, nitrate, oxygen and clarity. Fish waste becomes ammonia, the filter turns it into nitrite and then nitrate, and only a water change removes nitrate.
- **Fish.** Eight species in four rarities, each with its own temperature and pH range. A fish's look, sex and size come from its 32-byte genes. Fry become juveniles and then adults, as long as they are fed and healthy.
- **Disease.** Ich, fin rot and bloat each have a cause (water at the wrong temperature, dirty water, overfeeding) and one medicine that cures them. Quarantine keeps a sick fish from infecting its tank mates.
- **Breeding.** A healthy adult male and female lay an egg. The hatchery shows the odds of what could hatch before any pearls are spent.
- **Time.** The world advances in 15-minute steps whenever you come back, catching up at most 72 hours, so a long break leaves a tank that needs work and never a disaster.

Every number behind these rules is listed in [server/README.md](server/README.md#game-rules).

## On-chain, only where it matters

The game itself runs off-chain, so caring for fish is instant and free. The blockchain does one job: it records who owns a minted fish, and that fish's genes, without anyone having to trust the game server.

| Flow | What happens |
| --- | --- |
| Sign in | The wallet signs a short message to prove the address is yours. It is free and nothing goes on-chain. A guest tank is kept when you connect a wallet for the first time. |
| Mint | The server signs a voucher for one fish. Your wallet sends it to the `BaoFish` contract and pays the network fee. The server then reads the chain itself before it marks the fish as minted. |
| Ownership check | A minted fish can be sent or sold outside the game. When you sign in, or press the check on the Wallet page, the server reads which tokens your wallet holds and moves fish between tanks to match. |
| Metadata | Wallets and marketplaces ask the API for each token's description and picture, drawn from the same shapes the game uses. |

Minting is optional, and it is switched off until the server is given a network, a contract address and a signing key. The default network is the Polygon Amoy testnet; a local Hardhat chain is used for development.

**[BLOCKCHAIN_SPEC.md](BLOCKCHAIN_SPEC.md)** explains the whole design from zero, in Vietnamese: what a wallet, a signature, gas and an NFT are, and how each flow works in this codebase, file by file. The contract itself is documented in English in [chain/README.md](chain/README.md).

## How it is built

```
  Browser: React app  ── HTTP, JSON ──▶  API: Go  ── SQL ──▶  PostgreSQL
        │                                   │
        │ the keeper's wallet sends         │ read-only RPC calls verify
        │ the mint transaction              │ mints and ownership
        ▼                                   ▼
  ┌───────────────────────────────────────────────────────┐
  │              BaoFish contract (ERC-721)               │
  └───────────────────────────────────────────────────────┘
```

| Folder | What lives there | Read more |
| --- | --- | --- |
| [client/](client/) | The web app: React 19, TypeScript, Vite, plain CSS with design tokens, and three.js for the 3D tank. | [client/README.md](client/README.md) |
| [server/](server/) | The game API and simulation: Go, Gin, GORM, PostgreSQL. | [server/README.md](server/README.md) |
| [chain/](chain/) | The `BaoFish` contract, its tests and scripts: Solidity, OpenZeppelin, Hardhat. | [chain/README.md](chain/README.md) |

The API contract is written down once, in [client/src/api/types.ts](client/src/api/types.ts), and the server implements exactly that.

## Run it locally

You need Docker, Go 1.25 or newer, and Node.js 22.13 or newer.

```bash
docker compose up -d postgres             # database on localhost:5432

cd server && go run ./cmd/server          # API on http://localhost:4001
cd client && npm install && npm run dev   # app on http://localhost:4000
```

Open <http://localhost:4000>. The server creates its tables on first start and gives each new keeper a stocked demo tank.

To run everything in containers instead:

```bash
docker compose up --build
```

### Try minting on a local chain

It costs nothing: the chain runs on your machine and its coins are play money.

```bash
cd chain && npm install
npm run node            # terminal 1: a local chain on http://127.0.0.1:8545, keep it running
npm run deploy:local    # terminal 2: deploys BaoFish and prints its address
```

Then give the server that chain, the printed contract address and the local minter key, as described in [chain/README.md](chain/README.md#connect-the-app), and restart it. The Wallet page now offers to mint. Section 12.1 of [BLOCKCHAIN_SPEC.md](BLOCKCHAIN_SPEC.md) walks through the same steps with MetaMask.

## Checks

```bash
cd server && go vet ./... && go test ./...      # simulation, rules, API routes, voucher signatures
cd client && npm run lint && npm run build      # lint, type-check and production build
cd chain  && npm test                           # the contract
```

The server tests run on in-memory SQLite with a fake clock, so they need no database. `npm run e2e:local` in `chain/` plays the whole on-chain flow through a running API and a local chain: sign in, mint, read the metadata, transfer the token and check ownership. Its setup is described at the top of [chain/scripts/e2e-local.ts](chain/scripts/e2e-local.ts).

## Configuration

Everything has a working default for local development. These are the settings that matter once the game leaves your machine:

| Variable | What it is for |
| --- | --- |
| `JWT_SECRET` | Signs session tokens. Set a long random value. |
| `FRONTEND_URL` | The origin the app is served from: used for CORS and named in the wallet sign-in message. |
| `PUBLIC_API_URL` | Where the API is reachable from the internet. Token metadata links are built from it. |
| `VITE_API_URL` | The API address the web app is built with. |
| `BLOCKCHAIN_RPC`, `CONTRACT_ADDRESS`, `MINTER_PRIVATE_KEY` | Minting is on only when all three are set. The minter key signs vouchers; never commit it. |

The full list is in [server/README.md](server/README.md#environment), with examples in [server/.env.example](server/.env.example).

## Deployment

[Jenkinsfile](Jenkinsfile) deploys the `main` branch with Docker Compose: it pulls the source on the server, validates the compose file, runs the backend tests and the frontend lint, builds the images, starts the stack and waits for every service to report healthy.

Two things to know before a release:

- Secrets belong in a `.env` file next to [docker-compose.yml](docker-compose.yml) on the server, never in git.
- The API creates and upgrades its database schema at startup (`AUTO_MIGRATE=true`), including databases made by the first version of the game. Back up the database before deploying a new version.

## Documentation

| Document | What it covers |
| --- | --- |
| [BLOCKCHAIN_SPEC.md](BLOCKCHAIN_SPEC.md) | Blockchain and NFTs from zero, and every on-chain flow of this project (Vietnamese). |
| [server/README.md](server/README.md) | Endpoints, sign-in, every game rule with its numbers, data upgrades, tests. |
| [client/README.md](client/README.md) | App structure, how data flows, and the design rules. |
| [chain/README.md](chain/README.md) | The contract, the voucher flow, commands, and deploying to a testnet. |

<br />

<div align="center">

### Meet Bao. Build your aquarium. Keep the ocean moving.

[fish.b4f.site](https://fish.b4f.site)

</div>
