# Bao for Fish API

Backend for the NFT fish care and aquarium decoration experience, built with Gin, GORM, and PostgreSQL. CRUD operations, association preloading, migrations, and transactions use GORM throughout; the repository layer contains no raw SQL.

## Run locally

```powershell
docker compose up -d postgres
Copy-Item .env.example .env
go run ./cmd/server
```

The server runs at `http://localhost:8080` by default. With `AUTO_MIGRATE=true`, GORM creates the schema automatically. `SEED_DEMO_DATA=true` creates four NFT fish and a starter decoration inventory for each new player. The isolated `/demo/bootstrap` player is always seeded, so the frontend demo remains available when wallet seeding is disabled.

## Prototype authentication

Create a session with a wallet address:

```http
POST /api/v1/session/wallet
Content-Type: application/json

{
  "wallet_address": "0x1111111111111111111111111111111111111111",
  "display_name": "Alex"
}
```

All remaining APIs require this header:

```http
X-Wallet-Address: 0x1111111111111111111111111111111111111111
```

This header-based flow is intended for the FE integration stage. Before production, replace the session endpoint with a wallet nonce and signature challenge that issues an access token.

## Endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/v1/health` | Check the API and PostgreSQL health |
| `GET` | `/api/v1/demo/bootstrap` | Load the isolated demo aquarium without a wallet |
| `POST` | `/api/v1/session/wallet` | Create or restore a player from a wallet |
| `GET` | `/api/v1/bootstrap` | Load the player, aquarium, NFT fish, inventory, and tasks |
| `GET` | `/api/v1/fish` | List the wallet's NFT fish |
| `GET` | `/api/v1/fish/:fishID` | Get NFT fish details |
| `POST` | `/api/v1/fish/:fishID/care` | Perform `feed`, `clean`, or `play` |
| `PATCH` | `/api/v1/aquariums/:aquariumID` | Update the name, lighting, plants, toys, and bubbles |
| `GET` | `/api/v1/decorations` | List the decoration catalog and ownership state |
| `POST` | `/api/v1/decorations/:code/purchase` | Purchase a decoration with pearls |
| `GET` | `/api/v1/daily-tasks` | List today's tasks |
| `POST` | `/api/v1/daily-tasks/claim` | Claim all completed rewards |

Example care action:

```json
{
  "action": "play"
}
```

Example aquarium design update:

```json
{
  "light_theme": "moon",
  "plant_theme": "coral",
  "toy_theme": "castle",
  "bubbles_enabled": true
}
```

## Data model

- `players`: wallets, levels, XP, and pearls.
- `aquariums`: water state and active decoration themes.
- `fish_nfts`: token, contract, and chain data with care and bond stats.
- `decorations`: the accessory catalog.
- `player_decorations`: each player's inventory.
- `aquarium_decorations`: positions for extended decoration items.
- `care_logs`: fish care action history.
- `daily_tasks`: daily progress and claim state.

## Tests

```powershell
go test ./...
go vet ./...
```

Repository tests use pure-Go in-memory SQLite, so they run without CGO. The application runtime still uses PostgreSQL.
