<div align="center">

# BAO for Fish

### Your little ocean, alive with wonder.

A fish-keeping game where every fish is a friend with a personality of its own, and the ones you love can be yours on-chain.

[Explore the ocean at fish.b4f.site](https://fish.b4f.site)

</div>

<br />

<p align="center">
  <img src="./client/src/assets/bao-fish-hero.png" alt="Bao for Fish — a whimsical fish swimming through a glowing coral aquarium" width="100%" />
</p>

## A little ocean of your own

**Bao for Fish** is a fish-keeping game. You look after a real little ecosystem: fish that get hungry, water that slowly turns, a filter that clogs, fry that grow up. Look after it well and your fish thrive, pair up and fill the hatchery. Any fish you love can be minted as an NFT that lives in your own wallet.

Nothing ever dies. A neglected tank gets cloudy and its fish get sick, and good care always brings them back.

## What a keeper does

| Every day | Every week | Over time |
| --- | --- | --- |
| Feed the fish, play with them, and tick off the day's tasks. | Test the water, change part of it, rinse the filter, restock food and medicine. | Raise fry to adults, breed pairs, hatch eggs, and move up to a bigger tank. |
| Spot a sick fish early and move it to quarantine for treatment. | Tune the heater, air pump and light to what your species need. | Trade fish for pearls at the market, and mint favourites on-chain. |

| Page | What it is for |
| --- | --- |
| Tank | The living aquarium, with the care actions that are due right now. |
| Fish | Every fish you keep: health, mood, growth, family tree, history. |
| Water | Test-strip readings, the trend over time, equipment and water changes. |
| Hatchery | Pair two adults, preview the offspring, incubate and hatch eggs. |
| Supplies | Food, medicine, equipment, plants, toys and eggs, bought with pearls. |
| Market | Buy and sell fish with other keepers for pearls. |
| Logbook | Daily tasks, the journal of everything that happened, achievements, stats. |
| Wallet | Sign in with a wallet, mint fish as NFTs, check on-chain ownership. |

## Visual language

A dim room with one lit tank. The interface around the aquarium is matte deep-water teal and stays quiet; the only things that glow are the water and the fish in it. Colour is reserved for information: tide for anything you can act on, seagrass for healthy, lamp-yellow for caution and pearls, coral for danger. Water readings look like the test strips a keeper actually holds up to the light.

## How it is built

| Folder | What lives there | Read more |
| --- | --- | --- |
| [client/](client/) | The web app: React, TypeScript, Vite. | [client/README.md](client/README.md) |
| [server/](server/) | The game API and simulation: Go, Gin, GORM, Postgres. | [server/README.md](server/README.md) |
| [chain/](chain/) | The `BaoFish` ERC-721 contract, its tests and deploy scripts: Solidity, Hardhat. | [chain/README.md](chain/README.md) |

The game itself runs off-chain so that caring for fish is instant and free. The blockchain does one job: it records who owns a minted fish, and that fish's DNA, without anyone having to trust our server. **[BLOCKCHAIN_SPEC.md](BLOCKCHAIN_SPEC.md)** explains the whole design from zero (in Vietnamese): what a wallet, a signature, gas and an NFT are, and how sign-in, minting and ownership sync work in this codebase, file by file.

## Run it locally

You need Docker, Go and Node.js 22.13 or newer.

```bash
docker compose up -d postgres             # database on localhost:5432

cd server && go run ./cmd/server          # API on http://localhost:4001
cd client && npm install && npm run dev   # app on http://localhost:4000
```

Open <http://localhost:4000>. You start as a guest with a stocked tank; no wallet is needed to play.

Minting is switched off until the server is given a network, a contract address and a signing key. To try it for free on a local blockchain, follow section 12.1 of [BLOCKCHAIN_SPEC.md](BLOCKCHAIN_SPEC.md).

To run everything in containers instead: `docker compose up --build`.

<br />

<div align="center">

### Meet Bao. Build your aquarium. Keep the ocean moving.

[fish.b4f.site](https://fish.b4f.site)

</div>
