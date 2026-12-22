# Bao for Fish API

The game server of Bao for Fish, a virtual fishkeeping game: feeding, water chemistry, equipment, disease and quarantine, growth, breeding and the hatchery, a supplies shop, a pearl market, a logbook, daily tasks and achievements, behind real sign-in (guest sessions and wallet signatures).

Go, Gin and GORM on PostgreSQL. The contract the server implements is `client/src/api/types.ts` and `client/src/api/client.ts`; every route lives under `/api/v1`.

## Run locally

```powershell
docker compose up -d postgres
Copy-Item .env.example .env
go run ./cmd/server
```

The server listens on `http://localhost:4001`. With `AUTO_MIGRATE=true` it creates or upgrades the schema, seeds the item catalog, upgrades keepers from the first version of the game and stocks the market, all at startup and all safe to repeat.

```powershell
go build ./...
go vet ./...
go test ./...
```

Tests run on pure-Go in-memory SQLite with a fake clock, so they need neither CGO nor a database. The build works with `CGO_ENABLED=0`.

## Environment

| Variable | Default | Meaning |
| --- | --- | --- |
| `APP_ENV` | `development` | `production` makes the server warn about a default `JWT_SECRET` |
| `HOST`, `PORT` | `0.0.0.0`, `4001` | Listen address |
| `READ_TIMEOUT`, `WRITE_TIMEOUT` | `10s`, `15s` | HTTP timeouts |
| `DATABASE_URL` | empty | Full Postgres DSN; when empty the `POSTGRES_*` variables are used |
| `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_SSLMODE` | `localhost`, `5432`, `postgres`, `postgres`, `bao_for_fish`, `disable` | Database connection |
| `JWT_SECRET` | `change-me-in-production` | HS256 key for session tokens. Set a long random value |
| `JWT_EXPIRATION` | `24h` | Lifetime of a wallet session. Guest sessions always last 30 days |
| `FRONTEND_URL` | `http://localhost:4000` | Allowed browser origins: one origin, a comma-separated list, or `*`. Used for CORS and as the URI in the sign-in message |
| `PUBLIC_API_URL` | `http://localhost:4001/api/v1` | Where this API is reachable from outside (token metadata URLs) |
| `CHAIN_ID` | `80002` | Chain fish are minted on |
| `CHAIN_NAME` | `Polygon Amoy` | Shown to the client |
| `CHAIN_CURRENCY` | `POL` | Shown to the client |
| `CHAIN_EXPLORER_URL` | `https://amoy.polygonscan.com` | Shown to the client, which builds links to transactions and tokens from it. Set but empty (`CHAIN_EXPLORER_URL=`) means the chain has no explorer, as a local node does |
| `CHAIN_PUBLIC_RPC` | `https://polygon-amoy.drpc.org` | RPC URL the client adds to a wallet |
| `BLOCKCHAIN_RPC` | empty | RPC URL the server itself uses |
| `CONTRACT_ADDRESS` | empty | The fish NFT contract |
| `MINTER_PRIVATE_KEY` | empty | Key that signs mint vouchers. Its address needs `MINTER_ROLE` on the contract. Never commit it |
| `MINT_VOUCHER_TTL` | `15m` | How long a mint voucher can be used. Kept between 1 minute and 1 hour; anything unreadable means the default |
| `AUTO_MIGRATE` | `true` | Create and upgrade the schema at startup |
| `SEED_DEMO_DATA` | `true` | New keepers get the demo cast and a week of history instead of the plain starter |

Minting is enabled (`GET /chain/config` answers `enabled: true`) only when `BLOCKCHAIN_RPC`, `CONTRACT_ADDRESS` and `MINTER_PRIVATE_KEY` are all set and usable. A key or an address that cannot be read is logged as an error (never with the key) and the server runs with minting off. When minting is on, the server asks the node once at startup, in the background, whether it serves `CHAIN_ID` and whether the minter key holds `MINTER_ROLE`; a wrong answer or an unreachable node is logged as a warning and never stops the server.

CORS allows the methods `GET, POST, PATCH, DELETE, OPTIONS` and the headers `Authorization, Content-Type` for the origins in `FRONTEND_URL`.

## Responses

Every answer is an envelope. Field names are snake_case, times are RFC 3339 in UTC, empty lists are `[]` and never `null`.

```json
{ "success": true, "data": { } }
{ "success": false, "error": { "code": "TANK_FULL", "message": "The display tank is full (8 of 8 fish). ...", "details": null } }
```

A mutation answers `{ "snapshot": GameSnapshot, "outcome": ActionOutcome }`: the keeper's whole world after the action, and what the action did (`message`, `xp_gain`, `pearls_delta`, `warnings`, `unlocked_achievements` as titles, `level_up`, `fish_id`, `egg_id`).

| Code | Status | When |
| --- | --- | --- |
| `UNAUTHORIZED` | 401 | Missing, invalid or expired session token |
| `INVALID_SIGNATURE` | 401 | The signature was not made by the wallet |
| `NONCE_EXPIRED` | 401 | The sign-in message is older than 5 minutes, was used, or was never issued |
| `WALLET_REQUIRED` | 403 | A guest used a feature that needs a wallet |
| `VALIDATION_ERROR` | 400 | Malformed or out-of-range input |
| `PRICE_OUT_OF_RANGE` | 400 | Listing price outside 10–5000 pearls |
| `NOT_FOUND` | 404 | No such thing, or it belongs to someone else; also unknown routes and methods |
| `INSUFFICIENT_PEARLS`, `OUT_OF_STOCK`, `TANK_FULL`, `QUARANTINE_FULL`, `HATCHERY_FULL`, `FISH_NOT_SICK`, `MEDICINE_MISMATCH`, `FISH_BUSY`, `NOTHING_TO_FEED`, `WATER_CHANGE_TOO_SOON`, `FILTER_ALREADY_CLEAN`, `ITEM_ALREADY_OWNED`, `ITEM_LOCKED`, `EGG_NOT_READY`, `CANNOT_BREED`, `LISTING_CLOSED`, `OWN_LISTING`, `FISH_ON_CHAIN`, `LAST_FISH`, `NOTHING_TO_CLAIM` | 409 | The game refuses the action; the message says why and what to do |
| `ALREADY_MINTED` | 409 | A mint voucher was asked for a fish that is already an NFT |
| `TX_NOT_CONFIRMED` | 409 | The mint transaction is not in a block yet. Ask again in a few seconds |
| `TX_FAILED` | 409 | The mint transaction was mined and refused by the contract. Start again from a new voucher |
| `MINT_MISMATCH` | 409 | That transaction did not mint this fish to the keeper's wallet |
| `TOO_MANY_TOKENS` | 409 | The wallet holds more than 500 fish NFTs, more than one ownership check reads |
| `CHAIN_UNAVAILABLE` | 502 | The blockchain node did not answer, or not in time. Nothing was changed |
| `CHAIN_DISABLED` | 503 | Minting is switched off on this server |
| `DATABASE_UNAVAILABLE` | 503 | `/health` cannot reach the database |
| `INTERNAL_ERROR` | 500 | Anything unexpected; the cause is logged, not returned |

`CANNOT_BREED` carries every reason in `error.details` (an array of sentences); `error.message` is the first one.

## Signing in

Sessions are JWTs (HS256, signed with `JWT_SECRET`) sent as `Authorization: Bearer <token>`. The subject is the keeper's id.

1. **Guest.** `POST /auth/guest` creates a keeper with a starter world and answers `201` with `{ token, expires_at, created: true, snapshot }`. The session lasts 30 days. A guest can play everything except the blockchain features, which answer `WALLET_REQUIRED`.
2. **Challenge.** `POST /auth/nonce` with `{ "wallet_address": "0x…" }` answers `{ wallet_address, nonce, message, expires_at }`. The nonce is single-use and lives for 5 minutes; asking again replaces it.
3. **Verify.** The wallet signs `message` with `personal_sign` (EIP-191) and the client sends `POST /auth/verify` with `{ "wallet_address": "0x…", "signature": "0x…" }`. Then, in this order:
   - a keeper already has this wallet: that keeper is signed in (`created: false`);
   - the request carries a valid guest token: the guest keeper is promoted, keeping its whole world (`created: false`);
   - otherwise a new keeper is created (`created: true`, status `201`).

The message is exactly this, with the wallet in EIP-55 checksum form:

```text
Bao for Fish wants you to sign in with your wallet:
0xAbC…123

Sign this message to prove you own this wallet. It costs no gas and sends no transaction.

URI: http://localhost:4000
Chain ID: 80002
Nonce: 9f2c…
Issued At: 2026-03-02T09:00:00Z
```

`URI` is the request's `Origin` when it is one of the allowed origins, otherwise the first origin in `FRONTEND_URL`. A wrong signature answers `INVALID_SIGNATURE` and leaves the nonce usable; a nonce is consumed by the sign-in that succeeds. The recovery byte may be 27/28 or 0/1.

When minting is on, a wallet sign-in also runs the on-chain ownership check (see "Blockchain"), so the snapshot it answers with already holds the fish the wallet received. The check gets 3 seconds; when the node is slow or down the sign-in succeeds without it.

## Endpoints

Public:

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | API and database health |
| `GET` | `/catalog` | Species, diseases, items, tank tiers and the rules the client shows |
| `GET` | `/chain/config` | Network details and whether minting is enabled |
| `POST` | `/auth/guest` | Start a guest session |
| `POST` | `/auth/nonce` | Get the message a wallet has to sign |
| `POST` | `/auth/verify` | Sign in with the signature |
| `GET` | `/metadata/fish/:tokenId` | ERC-721 metadata of a minted or pending fish, as bare JSON without the envelope |
| `GET` | `/metadata/fish/:tokenId/image.svg` | The token's picture (`image/svg+xml`) |

With a session:

| Method | Path | Body or query | Purpose |
| --- | --- | --- | --- |
| `GET` | `/bootstrap` | | The keeper's whole world: player, tank, fish, eggs, inventory, daily tasks, agenda |
| `PATCH` | `/player` | `display_name` | Rename the keeper |
| `POST` | `/fish/:id/feed` | `food_code` | Feed one portion |
| `POST` | `/fish/:id/play` | | Play with a fish |
| `POST` | `/fish/:id/treat` | `medicine_code` | Give a dose of medicine |
| `POST` | `/fish/:id/move` | `location`: `tank` or `quarantine` | Move a fish |
| `PATCH` | `/fish/:id` | `name` | Rename a fish |
| `PATCH` | `/tank` | any of `name`, `light_theme`, `plant_theme`, `toy_theme`, `bubbles_enabled`, `light_on`, `target_temperature` | Tank settings |
| `POST` | `/tank/feed-all` | `food_code` | Feed every hungry fish in the display tank |
| `POST` | `/tank/water-change` | `percent`: 25 or 50 | Change water |
| `POST` | `/tank/clean-filter` | | Rinse the filter |
| `POST` | `/tank/test-water` | | Test the water and log the reading |
| `GET` | `/tank/readings` | `hours` 1–720, default 168 | The water log, oldest first |
| `GET` | `/shop` | | The catalog with ownership and what blocks a purchase |
| `POST` | `/shop/:code/purchase` | `quantity` 1–20, default 1 | Buy an item |
| `GET` | `/hatchery/preview` | `parent_a_id`, `parent_b_id` | Whether a pair can breed, and the odds |
| `POST` | `/hatchery/breed` | `parent_a_id`, `parent_b_id` | Breed a pair |
| `POST` | `/hatchery/eggs/:id/hatch` | `name`, may be empty | Hatch a ready egg |
| `GET` | `/market/listings` | `rarity`, `species_code`, `sort` (`newest`, `price_asc`, `price_desc`, `rarity`), `mine` | Open listings |
| `POST` | `/market/listings` | `fish_id`, `price_pearls` | List a fish |
| `DELETE` | `/market/listings/:id` | | Take a fish off the market |
| `POST` | `/market/listings/:id/buy` | | Adopt a listed fish |
| `GET` | `/journal` | `limit` 1–100 (default 40), `before_id`, `fish_id`, `kind` | The logbook, newest first |
| `POST` | `/daily-tasks/claim` | | Collect the pearls of finished tasks |
| `GET` | `/achievements` | | Every achievement with progress |
| `GET` | `/stats` | | Lifetime numbers |

With the session of a wallet keeper (a guest gets `WALLET_REQUIRED`, a server without minting `CHAIN_DISABLED`):

| Method | Path | Body | Purpose |
| --- | --- | --- | --- |
| `POST` | `/fish/:id/mint/voucher` | | A signed permission to mint this fish to the keeper's wallet |
| `POST` | `/fish/:id/mint/confirm` | `tx_hash` | Verify the mint transaction on-chain and mark the fish minted |
| `POST` | `/chain/sync` | | Bring the keeper's fish in line with the tokens the wallet holds |

See "Blockchain" below.

## Game rules

All numbers live in `internal/sim/rules.go` (simulation) and `internal/game/` (catalog and economy). `GET /catalog` returns the ones the client shows.

### Time

The world is simulated lazily: every request first advances the keeper's tank from where it stopped to now, in 15-minute steps. At most 72 hours are caught up, so a keeper who comes back after a long break finds a tank that needs work, not a disaster. Nothing ever dies: health stops at 5. Fish on the market are frozen. The same span gives the same result however it is chopped up, and a request that fails saves nothing, not even the tick.

### Water

| Parameter | Ideal | Warning limit | How it moves |
| --- | --- | --- | --- |
| Temperature | 24–27 °C | 22–29 °C | 0.5 °C an hour toward the heater target; 22 °C without a heater |
| pH | 6.8–7.6 | 6.4–8.0 | Toward 7.4 − 0.012 × nitrate |
| Ammonia | 0–0.25 ppm | 0.5 ppm | +0.10 ppm an hour per cm of fish per litre; the filter converts it |
| Nitrite | 0–0.25 ppm | 0.5 ppm | Made from ammonia; the filter converts it to nitrate |
| Nitrate | 0–20 ppm | 40 ppm | 4 ppm for every ppm of nitrite; only plants and water changes remove it |
| Oxygen | 80–100 % | 70 % | Toward 88 + 7 per air pump level − 16 × cm of fish per litre, plus plants while the light is on |
| Clarity | 80–100 | 50 | −0.15 an hour, faster with more fish, a worn filter and the light on |

- **Filter.** Levels 1–3 convert 0.12, 0.22 and 0.36 ppm of ammonia an hour when clean, and let the tank carry 1, 1.25 and 1.5 cm of fish per litre. Condition falls 0.6 points an hour; below 60 the filter converts proportionally less. Rinsing puts it back to 100 and is refused while the condition is above 85.
- **Heater.** Level 1 holds up to 26 °C, level 2 up to 30 °C. The target may be set from 20 °C to what the fitted heater holds; a higher target is refused with `VALIDATION_ERROR` and the limit in the message. `tank.equipment.max_target_temperature` is that limit (`null` without a heater).
- **Plants and light.** Kelp, coral and lotus take up 0.02, 0.03 and 0.045 ppm of nitrate an hour and add 2, 3 and 4 points of oxygen, only while the light is on.
- **Water change.** 25% or 50%, at most once every 30 minutes. Waste is diluted by that share, clarity jumps, and temperature, pH and oxygen move toward tap water (22 °C, pH 7.2). A 50% change costs every fish in the tank 3 happiness.
- **Bioload.** Total fish length against what the tank and filter carry, as a percentage. Above 100 the tank is overstocked.
- **Readings.** The water log gets an automatic reading every 3 simulated hours, one for every test and one for every water change. Readings are kept for 30 days.

**Score and status.** Each parameter scores 100 inside its ideal band, 60 at its warning limit, and 0 once it is as far past the warning limit as that limit is from the ideal band (ammonia: 100 up to 0.25 ppm, 60 at 0.5, 0 from 0.75). The water score is `0.4 × average + 0.6 × worst`, so one bad reading cannot hide behind six good ones.

| Score | Status |
| --- | --- |
| 90–100 | `pristine`, but only when every reading is inside its ideal band; otherwise `good` |
| 75–89 | `good` |
| 55–74 | `fair` |
| 35–54 | `poor` |
| 0–34 | `toxic` |

Status, the warnings of a water test and the water items of the agenda are all judged on the readings as the keeper sees them (temperature and nitrate to 0.1, pH, ammonia and nitrite to 0.01, oxygen and clarity whole), so the words never contradict the gauges.

### Fish

Per simulated hour in the display tank:

| Stat | Change |
| --- | --- |
| Fullness | −3.5 (fry −5) |
| Happiness | −1.2, softened 5% per toy bonus point |
| Health | +1.5 when fullness is at least 40, the water scores at least 70 and the fish is not sick |
| Health | −1.0 while fullness is under 15 |
| Health | −2.5 while sick (−1.0 in quarantine) |
| Health | −(0.5 + 0.06 × points under 50) while the water scores under 50 |

- **Condition**, worst first: `critical` (health under 20), `sick`, `stressed` (water under 55 or happiness under 30), `hungry` (fullness under 35), `thriving` (fullness, happiness and health all 80 or more), otherwise `healthy`.
- **Growth.** A fry becomes a juvenile after 24 hours and a juvenile an adult after 72 hours, counting only hours with fullness of at least 40 and health of at least 50. Each new stage gives the fish 25 XP. A fish gains a level every 100 XP.
- **Feeding.** One portion adds the food's nutrition to fullness. The meal earns 5 fish XP and 2 keeper XP and counts for tasks only when the fish was under 85 fullness. Feeding a fish at 90 or more fouls the water (+0.15 ppm ammonia) and gives it bloat 35% of the time.
- **Feed all** gives one portion to every fish in the display tank whose fullness is under 70, hungriest first, until the food runs out. `NOTHING_TO_FEED` when no tank fish is under 70. Fish in quarantine and on the market are not fed by it.
- **Playing** adds 12 happiness and 2 bond. It earns 10 fish XP and 3 keeper XP at most once every 20 minutes per fish.
- **Quarantine** holds 2 fish. Fish there do not catch or spread disease, lose less health while sick, and do not add to the tank's bioload.

### Disease

Rolled every 6 hours for each healthy fish in the display tank:

| Disease | Cause | Chance | Medicine |
| --- | --- | --- | --- |
| Ich | Water outside the species' temperature range | 10% + 15% per °C outside, at most 60%; 20% to catch it from a sick tank mate | `ich_remedy` |
| Fin rot | Ammonia or nitrite above 0.5 ppm, or clarity under 40 | 25% | `fin_tonic` |
| Bloat | Feeding a fish that is already full | 35% per overfeeding | `epsom_salt` |

A dose of the right medicine cures the fish and gives it 15 health and the keeper 10 XP. The wrong medicine answers `MEDICINE_MISMATCH` and uses nothing.

### Species

| Code | Name | Body | Rarity | Adult size | Temperature |
| --- | --- | --- | --- | --- | --- |
| `cloudscale_guppy` | Cloudscale Guppy | guppy | common | 5 cm | 21–28 °C |
| `deepwood_tetra` | Deepwood Tetra | tetra | common | 4 cm | 21–27 °C |
| `firetail_betta` | Firetail Betta | betta | rare | 7 cm | 24–30 °C |
| `azurefin_angelfish` | Azurefin Angelfish | angel | rare | 15 cm | 24–29 °C |
| `moonlit_goldfish` | Moonlit Goldfish | goldfish | epic | 18 cm | 18–26 °C |
| `coral_koi` | Coral Koi | koi | epic | 30 cm | 18–26 °C |
| `pearl_discus` | Pearl Discus | discus | legendary | 16 cm | 25–30 °C |
| `bao_dragonfish` | Bao Dragonfish | arowana | legendary | 45 cm | 24–30 °C |

Every range includes 25–26 °C, so one well-kept tank suits every fish. A fish's look (pattern, fin, three colours, shimmer), its sex and its individual size are derived from its 32-byte `genes`, which is also the value that goes on chain when it is minted.

### Supplies

A new keeper has 150 pearls, 20 portions of flakes, 6 of pellets, and the three default decorations.

| Code | Name | Pearls | Effect |
| --- | --- | --- | --- |
| `flakes` | Daily Flakes | 6 for 20 portions | +25 fullness |
| `pellets` | Sinking Pellets | 12 for 20 | +40 fullness |
| `bloodworms` | Frozen Bloodworms | 14 for 10 | +30 fullness, +10 happiness |
| `spirulina_wafers` | Spirulina Wafers | 14 for 10 | +30 fullness, +6 health |
| `ich_remedy` | Ich Remedy | 16 for 2 doses | Cures ich |
| `fin_tonic` | Fin Tonic | 16 for 2 | Cures fin rot |
| `epsom_salt` | Epsom Salt Bath | 12 for 2 | Cures bloat |
| `filter_2`, `filter_3` | Canister Filter, Sump Filter | 80, 180 | Filter level 2, 3 |
| `heater_1`, `heater_2` | Preset Heater, Titanium Heater | 45, 110 | Heater level 1 (to 26 °C), 2 (to 30 °C) |
| `air_pump_1`, `air_pump_2` | Air Stone, Twin Air Pump | 35, 90 | +7 oxygen each level |
| `tank_large`, `tank_reef` | Large Tank, Reef Tank | 260, 620 | 120 L for 14 fish, 240 L for 24 fish |
| `aqua`, `sunset`, `moon` | Aqua Glow, Coral Sunset, Moonlit Tide | 0, 24, 36 | Light themes |
| `kelp`, `coral`, `lotus` | Kelp Forest, Peach Coral, Sea Lotus | 0, 28, 42 | Plant level 1, 2, 3 |
| `hoop`, `castle`, `chest` | Coral Hoop, Sand Castle, Pearl Chest | 0, 32, 48 | Toy bonus 2, 3, 4 |
| `mystery_egg` | Mystery Egg | 40 | Hatches in 30 minutes: 70% common, 22% rare, 7% epic, 1% legendary |
| `rare_egg` | Rare Egg | 120 | 60 minutes: 65% rare, 28% epic, 7% legendary |
| `royal_egg` | Royal Egg | 320 | 120 minutes: 70% epic, 30% legendary |

The standard tank (60 L, 8 fish) is every keeper's first tank. Equipment is bought in order and fitted at once (`ITEM_LOCKED` when a level is skipped, `ITEM_ALREADY_OWNED` when it is fitted already). Decorations are bought once and switched with `PATCH /tank`. Buying an egg starts incubating it; a shop egg shows its species but hides its rarity until it hatches.

### Hatchery

- A pair can breed when both are adults of opposite sex, in the display tank, healthy (health 60 or more, fullness 40 or more, not sick), rested, not parent and child, and the keeper has 30 pearls and a free place among the 4 in the hatchery.
- Breeding costs 30 pearls, gives 10 keeper XP, and both parents rest for 24 hours. The egg incubates for 45 minutes.
- The egg takes the species of one parent (50/50). Its rarity is 42% the mother's, 42% the father's, 6% one step above the rarer parent and 10% one step below the more common one. Each gene group comes from one parent, with a 4% chance of mutation.
- Hatching puts a fry in the display tank (it needs room there) and gives 15 keeper XP. With an empty name the hatchery picks one: the name the egg's genes point at on its list of 30, or the next name on the list that none of the keeper's fish already has.

### Market

- A keeper can list an off-chain fish for 10–5000 pearls, except their last fish. A listed fish is out of the tank and cannot be cared for until the listing is cancelled. A fish that is minted or being minted answers `FISH_ON_CHAIN`.
- The buyer pays the price. The seller receives the price minus a 5% fee in whole pearls, rounded down: `fee = price × 5 / 100` in integer division, so a 39 pearl sale costs 1 pearl and a 19 pearl sale costs nothing.
- Bao's Hatchery, a keeper run by the server, keeps 8 fish on the market. No two of its listed fish share a name.

### Progress

| Daily task | Target | Pearls |
| --- | --- | --- |
| `feed_three` | Feed your fish three times | 5 |
| `play_twice` | Play with a fish twice | 4 |
| `test_water` | Test the water | 4 |
| `maintain_water` | Change the water or clean the filter | 7 |

Tasks belong to a UTC day. Finished tasks stay claimable on later days. Caring on consecutive days builds a streak.

| Achievement | Title | Needs | Pearls |
| --- | --- | --- | --- |
| `first_feeding` | First Meal | Feed a hungry fish | 5 |
| `feedings_50` | Well Fed | 50 feedings | 20 |
| `first_water_change` | Fresh Start | A water change | 5 |
| `water_changes_10` | Tide Keeper | 10 water changes | 20 |
| `pristine_tests_5` | Crystal Clear | 5 tests that find pristine water, at least 6 hours apart | 20 |
| `first_hatch` | New Life | Hatch an egg | 10 |
| `hatches_5` | Nursery Hand | Hatch 5 eggs | 30 |
| `species_6` | Curator | Keep 6 species at once | 25 |
| `cures_3` | Fish Doctor | Cure 3 sick fish | 20 |
| `streak_7` | Steady Hands | A 7-day care streak | 40 |
| `first_sale` | Open for Business | Sell a fish | 15 |
| `first_mint` | On the Record | Mint a fish | 25 |

Keeper XP: 2 for a useful feeding, 3 for playing, 3 for a water test (at most once every 6 hours), 6 for rinsing the filter, 8 for a water change, 10 for a treatment, 10 for breeding, 15 for hatching. Level 2 needs 100 XP and every level after that 50 more than the one before.

### Agenda

`snapshot.agenda` lists what needs attention, most urgent first: starving and hungry fish, sick fish and their medicine, quarantine advice, water changes, the filter, water tests, temperature, oxygen, overstocking, ready eggs, rewards to claim and low food. Each item has a `route` the client can link to.

### Wording

Sentences the server writes follow two rules the client relies on:

- Times are counted in whole units and never rounded up. Elapsed time reads "less than a minute", "12 minutes", "3 hours", "2 days": a test 46 hours old was "1 day ago". Waits read "less than a minute", "44 minutes", "2 h 10 min".
- "a" or "an" follows the sound of the next word: "an Azurefin Angelfish egg", "a Cloudscale Guppy egg", "an epic", "a rare".

## Data and upgrades

Layers: `model` (rows) → `repository` (GORM only, no raw SQL) → `service` (one transaction per action: lock the keeper, load, tick, act, pay achievements, save) → `handler` → `routes`. `sim` is the pure simulation, `game` the static rules and catalog, `dto` the JSON shapes.

Tables: `players`, `aquaria` (tanks), `fish_nfts` (fish), `eggs`, `inventory_items`, `market_listings`, `water_readings`, `journal_entries`, `daily_tasks`, `player_stats`, `player_achievements`, `auth_nonces`, `items`.

A database made by the first version of the game is upgraded in place at startup. Nothing that holds player data is dropped or renamed:

- keepers, pearls, levels, tanks, fish and owned decorations are kept;
- each old fish gets a species code from its old species name, genes, a sex, a growth stage and the chain status `offchain`. Its old `token_id` (such as `2-0183`) stays as an internal serial and is never read as a minted token; a real token id lives in `chain_token_id`;
- a tank that was kept warmer than 22 °C gets a level-1 heater set to its old temperature (at most 26 °C), and every keeper gets starter food;
- finished daily tasks of the old version stay claimable.

Each keeper is upgraded once (`players.world_version`); restarting changes nothing.

## Blockchain

The game runs off-chain. A wallet keeper can mint a fish as an ERC-721 token on the `BaoFish` contract (`../chain`); the token id is the fish id and the token carries the fish's genes. [BLOCKCHAIN_SPEC.md](../BLOCKCHAIN_SPEC.md) explains the design; this is what the server does.

One rule holds in all of it: **the chain is never asked anything inside a database transaction.** Every flow reads the chain first, then opens one transaction and checks the fish again before it writes.

### Minting

1. `POST /fish/:id/mint/voucher` answers `{ voucher: { to, token_id, genes, deadline }, signature, contract_address, chain_id }`: an EIP-712 `MintVoucher` signed with the minter key. `to` is the keeper's wallet in lower case; the three numbers are decimal strings. The fish must be the keeper's, not listed (`FISH_BUSY`) and not minted (`ALREADY_MINTED`). It becomes `pending`, and `fish.chain.mint_deadline` says when the voucher expires. Asking again signs a fresh voucher; the stored deadline only moves forward. The response is sent with `Cache-Control: no-store`.
2. The keeper's wallet calls `mintWithVoucher(voucher, signature)` on the contract.
3. `POST /fish/:id/mint/confirm` with `{ "tx_hash": "0x…" }` checks the chain: the transaction is in a block and succeeded (otherwise `TX_NOT_CONFIRMED` after a wait of up to 4 seconds, or `TX_FAILED`); its receipt holds a `FishMinted` event of the game's contract for this token, to the keeper's wallet, with the fish's genes (otherwise `MINT_MISMATCH`); and `ownerOf` names the keeper's wallet (`MINT_MISMATCH`, or `TX_NOT_CONFIRMED` when the node does not know the token yet). Then the fish is `minted` and the mint is counted, written to the logbook and paid with "On the Record". The chain reads take at most 10 seconds (`CHAIN_UNAVAILABLE`).

When all checks pass the chain wins, whatever the database said. Confirming a fish that is already minted answers its current state and never replaces the stored transaction hash.

### Ownership check

`POST /chain/sync`, and every wallet sign-in, reads the tokens the keeper's wallet holds and brings the database in line:

- a token in the wallet whose fish is not recorded as minted: the fish is marked minted (a mint the game was never told about; `mint_tx_hash` stays empty);
- a token in the wallet whose fish is in another keeper's tank: the fish moves to this keeper's display tank, with a bond of 5 and a `transfer` logbook entry for both keepers. A pearl listing of that fish is cancelled;
- a minted fish of the keeper whose token is in another wallet: the fish moves to the tank of the keeper with that wallet, or into custody when nobody has it;
- a `pending` fish whose voucher expired more than 10 minutes ago: back to `offchain` when its token does not exist, or when the id is taken by a token with other genes (that fish can never be minted on this contract, and the outcome warns about it); otherwise as above.

Custody is "Bao's Holding Tank", a keeper run by the server. Nobody can sign in as it and its tank is never simulated, so a fish waiting there does not get hungry, grow, fall sick or lose health. When the wallet that owns the token signs in, the fish moves to that keeper's tank.

Whatever does not add up is left alone and reported in `outcome.warnings`: a token without a fish, a token with other genes than the fish with its id, a minted fish whose token does not exist, a fish minted on another contract than `CONTRACT_ADDRESS`. These are signs of a contract and a database that do not belong together (a database that was reset, a local node that was restarted). An arriving fish is never turned away for lack of room; the outcome warns when the tank is over its capacity.

`outcome.message` is one line ("On-chain check: Pip left your tank."), and `outcome.fish_id` is set when the check was about exactly one fish that is still the keeper's. The chain is read within 20 seconds; when that runs out, or the node fails, the answer is `CHAIN_UNAVAILABLE` and nothing was changed. A wallet with more than 500 tokens answers `TOO_MANY_TOKENS`.

### Token metadata

`GET /metadata/fish/:tokenId` and `…/image.svg` are what `tokenURI` points wallets and marketplaces at (the contract's base URI is `PUBLIC_API_URL` + `/metadata/fish/`). They are public, answer without the envelope, allow every origin (`Access-Control-Allow-Origin: *`) and may be cached for a minute. Only a `pending` or `minted` fish has metadata; any other id, and anything that is not a plain decimal number, answers `404` in the usual envelope. `external_url` is the first origin of `FRONTEND_URL` + `/fish/<id>`. They are served even when minting is off, because tokens outlive the server's settings.

### Where the code is

| What | Where |
| --- | --- |
| Voucher and EIP-712 signing, JSON-RPC client, contract reader, metadata, picture | `internal/chain` |
| `MintVoucher`, `ConfirmMint` | `internal/service/mint_service.go` |
| `SyncChain`, and the check at sign-in | `internal/service/chain_sync.go` |
| `TokenMetadata`, `TokenImage` | `internal/service/metadata_service.go` |
| Interfaces for the signer and the reader, time budgets, custody, `CheckChainSetup` | `internal/service/chain.go` |
| The five handlers | `internal/handler/chain_handler.go` |
| Routes | `registerChainRoutes` in `internal/routes/routes.go` |
| Building the signer and the reader, the startup check | `connectChain`, `checkChain` in `cmd/server/main.go` |
| A fake contract for tests | `internal/chain/chaintest` |

## Tests

```powershell
go test ./...
```

- `internal/sim`: the simulation on its own (decay, the nitrogen cycle, heating, growth, disease, determinism, score and status).
- `internal/game`: genes, looks, odds tables, names, catalog consistency.
- `internal/auth`, `config`: tokens, the sign-in message, signatures, settings.
- `internal/chain`: voucher signatures against the contract's own test vector, the JSON-RPC client and the contract reader against a fake node, metadata, and the picture against the client's shapes and its own sprite. `testdata/golden.cjs` (run with `node` from the repository root) writes what the client's `FishSprite` draws into `testdata/sprite-golden.json`; the picture must match it element for element, and the tests fail when `client/src/fish/FishSprite.tsx` or `fishArt.ts` has changed since the script last ran.
- `internal/service`: the wording helpers (whole-unit times, articles); minting, the ownership check and token metadata with a real voucher signer and a fake contract (`internal/chain/chaintest`). Those tests also fail when the chain is read while a database transaction is open.
- `internal/routes`: the whole API over HTTP on in-memory SQLite with a fake clock: sign-in, care, tank, shop, hatchery, market, progress, the blockchain routes, and the upgrade of a first-version database.

One test talks to a real PostgreSQL and is skipped unless it is pointed at one:

```powershell
$env:BAO_LEGACY_POSTGRES_DSN = "host=localhost port=5432 user=postgres password=postgres dbname=bao_for_fish sslmode=disable"
go test ./internal/routes/ -run TestLegacyPostgres -v
```

It migrates the database the way the server does at startup and loads an old keeper's snapshot. With `BAO_LIVE_URL` set to the `/api/v1` URL of a server already running on that database, it instead signs the old keeper in over HTTP with a throwaway wallet. Use a copy of the database for either mode.

The blockchain flow can also be run for real against a local node: the script signs in with a local test wallet, mints a fish, reads its metadata, sends the token to another wallet and back, and checks the game after every step.

```powershell
cd ../chain
npm run node         # terminal 1, keep it running
npm run e2e:local    # terminal 2: no API on :4011 yet, so it deploys a fresh contract and prints the settings
# start an API on :4011 with those settings and a new, empty database, then:
npm run e2e:local    # runs the flow
```
