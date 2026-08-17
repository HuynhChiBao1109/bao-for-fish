# Bao for Fish API

Backend cho flow nuôi và trang trí cá NFT, xây bằng Gin, GORM và PostgreSQL. Toàn bộ CRUD, preload association, migration và transaction đều dùng GORM; repository không chứa raw SQL.

## Chạy local

```powershell
docker compose up -d postgres
Copy-Item .env.example .env
go run ./cmd/server
```

Server mặc định chạy tại `http://localhost:8080`. Khi `AUTO_MIGRATE=true`, GORM tự tạo schema. `SEED_DEMO_DATA=true` tạo 4 cá NFT và inventory phụ kiện cho người chơi mới.

## Xác thực prototype

Tạo phiên bằng địa chỉ ví:

```http
POST /api/v1/session/wallet
Content-Type: application/json

{
  "wallet_address": "0x1111111111111111111111111111111111111111",
  "display_name": "An"
}
```

Các API còn lại cần header:

```http
X-Wallet-Address: 0x1111111111111111111111111111111111111111
```

Header này phù hợp cho giai đoạn nối FE. Trước khi production cần thay endpoint tạo phiên bằng nonce + chữ ký ví và phát access token.

## Endpoints

| Method | Endpoint | Chức năng |
| --- | --- | --- |
| `GET` | `/api/v1/health` | Health check API và PostgreSQL |
| `POST` | `/api/v1/session/wallet` | Tạo/khôi phục người chơi từ ví |
| `GET` | `/api/v1/bootstrap` | Player, bể cá, cá NFT, inventory và nhiệm vụ |
| `GET` | `/api/v1/fish` | Danh sách cá NFT của ví |
| `GET` | `/api/v1/fish/:fishID` | Chi tiết cá NFT |
| `POST` | `/api/v1/fish/:fishID/care` | `feed`, `clean` hoặc `play` |
| `PATCH` | `/api/v1/aquariums/:aquariumID` | Đổi tên, ánh sáng, cây, đồ chơi, bong bóng |
| `GET` | `/api/v1/decorations` | Catalog phụ kiện và trạng thái sở hữu |
| `POST` | `/api/v1/decorations/:code/purchase` | Mua phụ kiện bằng ngọc trai |
| `GET` | `/api/v1/daily-tasks` | Nhiệm vụ trong ngày |
| `POST` | `/api/v1/daily-tasks/claim` | Nhận toàn bộ thưởng đã hoàn thành |

Ví dụ chăm cá:

```json
{
  "action": "play"
}
```

Ví dụ lưu thiết kế bể:

```json
{
  "light_theme": "moon",
  "plant_theme": "coral",
  "toy_theme": "castle",
  "bubbles_enabled": true
}
```

## Data model

- `players`: ví, level, XP và ngọc trai.
- `aquariums`: trạng thái nước và theme trang trí đang dùng.
- `fish_nfts`: token/contract/chain cùng chỉ số chăm sóc và độ thân thiết.
- `decorations`: catalog phụ kiện.
- `player_decorations`: inventory người chơi.
- `aquarium_decorations`: vị trí các item trang trí mở rộng.
- `care_logs`: lịch sử hành động chăm cá.
- `daily_tasks`: tiến độ và trạng thái claim theo ngày.

## Kiểm thử

```powershell
go test ./...
go vet ./...
```

Repository tests dùng SQLite thuần Go in-memory, vì vậy chạy được trong môi trường không có CGO; runtime vẫn dùng PostgreSQL.
