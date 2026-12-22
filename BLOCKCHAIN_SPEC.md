# Blockchain và NFT trong Bao for Fish: spec từ A đến Z

Tài liệu này viết cho người đã quen làm web (React, Go, Postgres, Docker) nhưng **chưa từng làm blockchain**. Đọc xong bạn sẽ:

1. Hiểu blockchain, ví, chữ ký, gas, smart contract và NFT ở mức đủ để tự đọc và sửa code.
2. Biết chính xác dự án này dùng blockchain cho việc gì, **không** dùng cho việc gì, và vì sao.
3. Lần theo được từng luồng (đăng nhập bằng ví, mint cá thành NFT, đồng bộ quyền sở hữu) qua đúng file trong repo.
4. Tự chạy được toàn bộ luồng trên máy, rồi deploy lên testnet.

Cách đọc: Phần 1 là bức tranh tổng. Phần 2 và 3 là kiến thức nền, mỗi mục đều gắn với một chỗ cụ thể trong dự án. Phần 4 đến 9 là spec của dự án. Phần 10 đến 13 là vận hành. Cuối tài liệu có bảng thuật ngữ và bản đồ code.

> Quy ước: thuật ngữ tiếng Anh được giữ nguyên (mint, gas, smart contract...) vì mọi tài liệu, thư viện và thông báo lỗi bạn gặp sau này đều dùng đúng những từ đó.

## Mục lục

1. [Bức tranh trong một phút](#1-bức-tranh-trong-một-phút)
2. [Blockchain từ con số 0](#2-blockchain-từ-con-số-0)
3. [NFT từ con số 0](#3-nft-từ-con-số-0)
4. [Kiến trúc blockchain của Bao for Fish](#4-kiến-trúc-blockchain-của-bao-for-fish)
5. [Luồng 1: đăng nhập bằng ví](#5-luồng-1-đăng-nhập-bằng-ví)
6. [Luồng 2: mint cá thành NFT](#6-luồng-2-mint-cá-thành-nft)
7. [Luồng 3: đồng bộ quyền sở hữu](#7-luồng-3-đồng-bộ-quyền-sở-hữu)
8. [Luồng 4: metadata cho ví và marketplace](#8-luồng-4-metadata-cho-ví-và-marketplace)
9. [Giải phẫu smart contract BaoFish](#9-giải-phẫu-smart-contract-baofish)
10. [Bảo mật](#10-bảo-mật)
11. [Cấu hình và môi trường](#11-cấu-hình-và-môi-trường)
12. [Thực hành từng bước](#12-thực-hành-từng-bước)
13. [Chi phí](#13-chi-phí)
14. [Lộ trình mở rộng](#14-lộ-trình-mở-rộng)
15. [Câu hỏi thường gặp](#15-câu-hỏi-thường-gặp)
16. [Thuật ngữ](#16-thuật-ngữ)
17. [Bản đồ code](#17-bản-đồ-code)

---

## 1. Bức tranh trong một phút

Bao for Fish là một game nuôi cá. Gần như toàn bộ game chạy **off-chain**: cá đói dần, nước bẩn dần, cá lớn lên, sinh sản, mua bán bằng ngọc trai (pearl). Tất cả nằm trong Postgres và do server Go tính toán. Lý do: những việc này xảy ra liên tục, phải miễn phí và tức thì. Blockchain thì chậm và mỗi lần ghi đều tốn phí.

Blockchain chỉ làm đúng **một việc mà database không làm được**: chứng minh một con cá thuộc về một người mà không cần tin vào server của chúng ta. Khi người chơi "mint" một con cá, con cá đó trở thành một NFT (token ERC-721) trong ví của họ. Từ lúc đó:

- Ai sở hữu con cá do blockchain quyết định, không phải bảng `fish_nfts` trong Postgres.
- Người chơi có thể chuyển hoặc bán nó ở bất cứ đâu hỗ trợ NFT (ví, OpenSea...), kể cả khi game sập.
- "DNA" của con cá (`genes`, 256 bit quyết định hình dáng và màu sắc) được ghi vĩnh viễn trên chain.

| Dữ liệu | Nằm ở đâu | Vì sao |
| --- | --- | --- |
| Ai sở hữu con cá đã mint | Blockchain (contract `BaoFish`) | Đây là giá trị cốt lõi của NFT: quyền sở hữu không phụ thuộc server |
| `genes` (DNA) của cá đã mint | Blockchain | Bất biến, ai cũng kiểm chứng được |
| Tên, level, độ no, sức khoẻ, bệnh, tuổi | Postgres | Thay đổi liên tục, phải miễn phí |
| Chất lượng nước, thiết bị, đồ trang trí | Postgres | Như trên |
| Ngọc trai (pearl), chợ cá, nhật ký | Postgres | Như trên |
| Cá chưa mint | Postgres | Chưa có gì trên chain |

Ba luồng blockchain của dự án, theo thứ tự người chơi gặp:

1. **Đăng nhập bằng ví**: ký một thông điệp (miễn phí) để chứng minh "tôi là chủ địa chỉ ví này". Không có giao dịch nào.
2. **Mint**: server ký một "voucher" cho con cá; ví của người chơi gửi một giao dịch kèm voucher đó lên contract và trả phí gas. Contract tạo NFT.
3. **Đồng bộ**: server đọc lại từ chain xem ví đang giữ những token nào và cập nhật bể cá cho khớp.

Game vẫn chạy đầy đủ khi không cấu hình blockchain. Khách (guest) chơi mọi thứ trừ mint.

---

## 2. Blockchain từ con số 0

### 2.1 Blockchain là gì

Hãy bắt đầu từ thứ bạn đã biết. Postgres của dự án là một database do **một bên** (bạn) kiểm soát: bạn có quyền `UPDATE fish_nfts SET owner_id = ...` bất cứ lúc nào, và người chơi buộc phải tin bạn không làm thế.

Blockchain là một database mà **không bên nào kiểm soát một mình**:

- Hàng nghìn máy tính (**node**) cùng giữ một bản sao giống hệt nhau.
- Dữ liệu chỉ được **thêm vào**, không sửa, không xoá. Các thay đổi được gom thành **block**; mỗi block chứa mã băm (hash) của block trước nó, tạo thành một chuỗi. Sửa một block cũ làm hỏng mọi block sau, nên ai cũng phát hiện được.
- Muốn thay đổi dữ liệu, bạn gửi một **transaction** (giao dịch) có chữ ký số của mình. Các node kiểm tra chữ ký và luật, rồi **đồng thuận** (consensus) đưa giao dịch vào block kế tiếp.

| | Postgres của bạn | Blockchain |
| --- | --- | --- |
| Ai được ghi | Server của bạn | Bất kỳ ai, nếu ký hợp lệ và trả phí |
| Ai được đọc | Người bạn cho phép | Tất cả mọi người, mọi dữ liệu đều công khai |
| Sửa và xoá | Được | Không. Chỉ thêm |
| Tốc độ ghi | Mili giây | Vài giây đến vài phút |
| Chi phí ghi | Gần như bằng 0 | Tốn phí (gas) mỗi lần |
| Cần tin ai | Tin bạn | Tin vào toán học và số đông node |

Hệ quả cho thiết kế: **chỉ đưa lên chain thứ thật sự cần sự tin cậy công khai**. Trong dự án đó là quyền sở hữu và DNA của cá. Mọi thứ khác để trong Postgres.

### 2.2 Tài khoản, khoá và ví

Trên blockchain không có username và password. Danh tính là một cặp khoá:

- **Private key** (khoá bí mật): 32 byte ngẫu nhiên. Ai có nó thì có toàn quyền với tài khoản. Không có "quên mật khẩu".
- **Public key**: suy ra từ private key bằng toán elliptic curve (đường cong secp256k1). Không suy ngược được.
- **Address** (địa chỉ): 20 byte cuối của `keccak256(public key)`, viết dạng `0x` + 40 ký tự hex. Ví dụ `0x70997970C51812dc3A010C7d01b50e0d17dc79C8`. Đây là "số tài khoản" công khai.

**Ví** (wallet, ví dụ MetaMask) là phần mềm giữ private key và ký thay bạn. Ví **không chứa** coin hay NFT; tài sản nằm trên blockchain, ví chỉ giữ chìa khoá. **Seed phrase** (12 hoặc 24 từ tiếng Anh) là bản sao lưu để sinh lại toàn bộ private key của ví. Lộ seed phrase là mất hết.

Trong trình duyệt, MetaMask gắn một object `window.ethereum` vào trang web. Web app gọi nó để xin địa chỉ, xin ký, xin gửi giao dịch; mỗi lần như vậy MetaMask bật popup hỏi người dùng. **Web app không bao giờ thấy private key.**

Trong dự án: toàn bộ việc nói chuyện với ví nằm trong một file, [client/src/chain/wallet.ts](client/src/chain/wallet.ts). Hàm `connectWallet()` gọi `eth_requestAccounts` để lấy địa chỉ.

Dự án có hai loại "tài khoản":

- Ví của **người chơi**, nằm trong MetaMask của họ.
- Ví của **server**, gọi là **minter**: một private key đặt trong biến môi trường `MINTER_PRIVATE_KEY`. Nó chỉ dùng để ký voucher (xem Phần 6), không giữ tiền và không gửi giao dịch.

### 2.3 Hai kiểu "ký": ký thông điệp và gửi giao dịch

Đây là điểm người mới hay nhầm nhất. MetaMask có thể bật hai loại popup rất khác nhau:

| | Ký thông điệp (sign message) | Gửi giao dịch (send transaction) |
| --- | --- | --- |
| Việc xảy ra | Ví tạo chữ ký cho một đoạn dữ liệu. Không có gì gửi lên chain | Ví ký một giao dịch và phát lên mạng; nó được ghi vào block |
| Phí | Miễn phí | Tốn gas |
| Thay đổi trạng thái chain | Không | Có |
| Dùng trong dự án | Đăng nhập (Phần 5). Server cũng ký voucher theo kiểu này (Phần 6) | Mint cá (Phần 6) |

**Chữ ký số** hoạt động thế nào: từ (private key, dữ liệu) tính ra chữ ký 65 byte. Ai có (dữ liệu, chữ ký) đều tính ngược ra được **địa chỉ đã ký**, phép này gọi là `ecrecover`. Không cần biết private key để kiểm tra. Mọi cơ chế trong dự án đều dựa trên đúng phép này:

- Đăng nhập: server `ecrecover` chữ ký của người chơi, so với địa chỉ họ khai.
- Mint: contract `ecrecover` chữ ký trên voucher, kiểm tra người ký có phải minter không.

Có hai chuẩn ký thông điệp mà dự án dùng:

- **EIP-191 `personal_sign`**: ký một đoạn văn bản người đọc được. Ví tự thêm tiền tố `"\x19Ethereum Signed Message:\n" + độ dài` trước khi băm, để chữ ký này không bao giờ trùng với một giao dịch thật. Dùng cho đăng nhập.
- **EIP-712 typed data**: ký một struct có kiểu rõ ràng (ví dụ `MintVoucher{to, tokenId, genes, deadline}`), kèm một "domain" gồm tên ứng dụng, chain id và địa chỉ contract. Nhờ domain, chữ ký cho contract A trên chain X vô dụng với contract B hoặc chain Y. Dùng cho voucher.

### 2.4 Gas, phí và đồng coin gốc

Mỗi giao dịch bắt các node phải tính toán và lưu trữ. Để trả công và chống spam, người gửi trả phí:

```
phí = lượng gas đã dùng × giá gas
```

- **Gas** đo khối lượng tính toán. Chuyển coin tốn 21.000 gas. Mint một NFT trong dự án tốn khoảng 150.000 đến 200.000 gas.
- **Giá gas** dao động theo độ đông của mạng, tính bằng gwei (1 gwei = 0,000000001 coin).
- Phí trả bằng **coin gốc** (native coin) của mạng: ETH trên Ethereum, **POL** trên Polygon.

Ai gửi giao dịch thì người đó trả gas. Trong dự án, **người chơi** gửi giao dịch mint nên người chơi trả gas. Đây là lựa chọn có chủ đích, giải thích ở mục 6.1.

### 2.5 Smart contract

Smart contract là **một chương trình được lưu trên blockchain**. Nó có địa chỉ riêng, có biến lưu trữ riêng (storage), và các hàm mà ai cũng gọi được bằng giao dịch.

- Viết bằng **Solidity**, biên dịch thành bytecode cho **EVM** (Ethereum Virtual Machine), cái máy ảo mà mọi node cùng chạy.
- **Deploy** là gửi một giao dịch đặc biệt chứa bytecode. Sau đó contract có một địa chỉ cố định.
- Code **không sửa được** sau khi deploy. Sai thì deploy contract mới. Vì vậy test kỹ quan trọng hơn hẳn so với backend thông thường.
- Gọi hàm có hai kiểu:
  - **Đọc** (`view`): miễn phí, tức thì, không cần chữ ký. Ví dụ `ownerOf(12)`.
  - **Ghi**: phải là một giao dịch, tốn gas. Ví dụ `mintWithVoucher(...)`.
- **Event** (còn gọi là log): contract phát ra các bản ghi như `Transfer(from, to, tokenId)`. Ứng dụng bên ngoài đọc event để biết chuyện gì đã xảy ra.
- **ABI** (Application Binary Interface): bản mô tả các hàm và event của contract, tương tự file OpenAPI của một REST API. Client cần ABI để biết cách đóng gói tham số.

So với thứ bạn đã biết: contract giống một microservice mà code công khai, không ai tắt được, không ai sửa được, và mỗi lần ghi dữ liệu người gọi phải trả tiền.

Trong dự án có đúng một contract: [chain/contracts/BaoFish.sol](chain/contracts/BaoFish.sol). Phần 9 đọc nó từng dòng.

### 2.6 RPC: ứng dụng nói chuyện với blockchain thế nào

Ứng dụng không tự chạy node. Nó gọi một **RPC endpoint**, là một URL HTTP nhận lệnh JSON-RPC:

```json
{"jsonrpc":"2.0","id":1,"method":"eth_call","params":[{"to":"0xContract...","data":"0x6352211e...000c"},"latest"]}
```

Các lệnh dự án dùng:

| Lệnh | Tác dụng | Ai gọi |
| --- | --- | --- |
| `eth_requestAccounts` | Xin địa chỉ ví | Client gọi MetaMask |
| `personal_sign` | Xin ký thông điệp | Client gọi MetaMask |
| `eth_sendTransaction` | Gửi giao dịch mint | Client gọi MetaMask |
| `wallet_switchEthereumChain` | Yêu cầu ví chuyển mạng | Client gọi MetaMask |
| `eth_call` | Gọi hàm đọc của contract (`ownerOf`, `balanceOf`...) | Server gọi RPC |
| `eth_getTransactionReceipt` | Lấy kết quả một giao dịch | Server gọi RPC |

Nhà cung cấp RPC phổ biến: Alchemy, Infura, QuickNode, hoặc RPC công cộng của chính mạng đó. RPC công cộng miễn phí nhưng giới hạn tốc độ; chạy thật nên dùng nhà cung cấp có API key.

**Block explorer** (Polygonscan, Etherscan) là trang web để con người xem blockchain: tra giao dịch, địa chỉ, contract. Khi debug, đây là công cụ bạn mở nhiều nhất.

### 2.7 Các mạng: mainnet, testnet, local

Cùng một contract có thể deploy lên nhiều mạng. Mỗi mạng có một **chain id** để phân biệt:

| Mạng | Chain id | Coin | Dùng khi nào |
| --- | --- | --- | --- |
| Hardhat local | 31337 | ETH giả | Phát triển trên máy. Nhanh, miễn phí, reset tuỳ ý |
| Polygon Amoy (testnet) | 80002 | POL giả, xin từ faucet | Thử nghiệm công khai trước khi chạy thật |
| Polygon PoS (mainnet) | 137 | POL thật | Chạy thật |

Vì sao dự án chọn **Polygon**: nó chạy EVM nên dùng được y nguyên công cụ của Ethereum, trong khi phí thấp hơn Ethereum mainnet hàng trăm lần, hợp với game. Mặc định dự án trỏ vào Amoy (`CHAIN_ID=80002`).

**Faucet** là trang web phát coin testnet miễn phí để bạn trả gas khi thử nghiệm. Coin testnet không có giá trị.

---

## 3. NFT từ con số 0

### 3.1 Fungible và non-fungible

- **Fungible** (thay thế được): 1 POL nào cũng như 1 POL nào. Chuẩn token là **ERC-20**. Contract ERC-20 lưu `mapping(địa chỉ => số dư)`.
- **Non-fungible** (không thay thế được): mỗi token là duy nhất và có một số định danh, gọi là `tokenId`. Chuẩn là **ERC-721**. Contract ERC-721 lưu `mapping(tokenId => địa chỉ chủ)`.

Một NFT, về bản chất kỹ thuật, chỉ là **một dòng trong mapping đó**: "token số 12 của contract `0xABC...` thuộc về địa chỉ `0x7099...`". Hết. Hình ảnh, tên và chỉ số nằm ở chỗ khác (mục 3.3).

"ERC" là tên các chuẩn do cộng đồng Ethereum thống nhất. Tuân theo chuẩn thì mọi ví và marketplace tự hiểu token của bạn mà không cần tích hợp riêng.

### 3.2 ERC-721 gồm những gì

Một contract ERC-721 phải có các hàm sau. Bạn không phải tự viết, thư viện OpenZeppelin đã cài sẵn.

| Hàm | Ý nghĩa |
| --- | --- |
| `ownerOf(tokenId)` | Ai sở hữu token này |
| `balanceOf(address)` | Địa chỉ này có bao nhiêu token |
| `transferFrom(from, to, tokenId)` và `safeTransferFrom(...)` | Chuyển token |
| `approve(to, tokenId)`, `setApprovalForAll(operator, bool)` | Uỷ quyền cho người khác (ví dụ marketplace) chuyển token thay mình |
| `tokenURI(tokenId)` | Trả về URL tới metadata của token |
| Event `Transfer(from, to, tokenId)` | Phát ra mỗi lần token đổi chủ, kể cả khi mint (`from` là địa chỉ 0) |

Dự án dùng thêm phần mở rộng **ERC721Enumerable**, có `totalSupply()`, `tokenByIndex(i)` và quan trọng nhất là `tokenOfOwnerByIndex(owner, i)`. Hàm này cho phép hỏi "liệt kê mọi token của ví này". ERC-721 gốc không trả lời được câu đó. Mục 7 giải thích vì sao dự án cần nó.

### 3.3 Metadata: hình ảnh và thuộc tính nằm ở đâu

Lưu ảnh trên chain cực đắt. Vì thế chuẩn ERC-721 chỉ lưu một URL: `tokenURI(12)` trả về ví dụ `https://fish.b4f.site/api/v1/metadata/fish/12`. URL đó trả về một JSON theo format mà ví và marketplace đều hiểu:

```json
{
  "name": "Bao #12",
  "description": "A Cloudscale Guppy raised in Bao for Fish.",
  "image": "https://fish.b4f.site/api/v1/metadata/fish/12/image.svg",
  "attributes": [
    { "trait_type": "Species", "value": "Cloudscale Guppy" },
    { "trait_type": "Rarity", "value": "Legendary" },
    { "trait_type": "Level", "value": 12, "display_type": "number" }
  ]
}
```

Có ba cách đặt metadata, mỗi cách một đánh đổi:

| Cách | Ưu | Nhược | Dự án |
| --- | --- | --- | --- |
| Server của mình (HTTP) | Dễ. Cập nhật được, ví dụ level tăng | Server sập thì ảnh mất; phải tin server | **Đang dùng** |
| IPFS (lưu trữ phi tập trung, địa chỉ theo nội dung) | Bất biến, không phụ thuộc server | Không cập nhật được; phải "pin" file | Lộ trình |
| On-chain hoàn toàn (SVG trong contract) | Bền vững nhất | Đắt, phức tạp | Không |

Dự án chọn cách một vì cá là NFT **động**: level và giai đoạn sống thay đổi theo thời gian. Phần không được phép thay đổi (DNA) thì đã nằm on-chain qua `genesOf(tokenId)`. Ai muốn kiểm chứng có thể tự suy ra hình dáng con cá từ `genes`.

### 3.4 "Sở hữu NFT" nghĩa là gì

Nói chính xác: bạn nắm private key của địa chỉ mà contract ghi là `ownerOf(tokenId)`. Điều đó cho bạn:

- Quyền chuyển hoặc bán token mà không cần ai cho phép, kể cả đội phát triển game.
- Bằng chứng công khai, không giả mạo được, rằng token thuộc về bạn.

Nó **không** tự động cho bạn bản quyền hình ảnh, và không đảm bảo game sẽ luôn tồn tại để con cá "sống". Nên nói điều này thẳng với người chơi. Trang Wallet của game có mục "How it works" ghi rõ cái gì on-chain, cái gì ở lại trong game.

### 3.5 Vòng đời của một NFT

- **Mint**: tạo token mới. Về mặt kỹ thuật là ghi `owner[tokenId] = địa chỉ` và phát event `Transfer(0x0, to, tokenId)`.
- **Transfer**: đổi chủ.
- **Burn**: huỷ token (dự án không dùng).
- **List và sell trên marketplace**: chủ token `approve` cho contract của marketplace; khi có người mua, marketplace chuyển token và tiền trong cùng một giao dịch.

---

## 4. Kiến trúc blockchain của Bao for Fish

### 4.1 Nguyên tắc thiết kế

1. **Game chạy off-chain, quyền sở hữu nằm on-chain.** Không hành động chăm cá nào chạm vào blockchain.
2. **Blockchain là tuỳ chọn.** Không cấu hình chain thì game vẫn chạy đủ; chỉ nút Mint bị khoá.
3. **Server không bao giờ gửi giao dịch.** Server chỉ *ký* (miễn phí) và *đọc* (miễn phí). Vì vậy server không cần giữ coin, và khoá của server có lộ cũng không mất tiền.
4. **Với cá đã mint, chain là nguồn chân lý.** Database chỉ là bản sao được đồng bộ lại từ chain.
5. **Người chơi không bao giờ đưa private key cho game.** Mọi chữ ký xảy ra bên trong ví của họ.

### 4.2 Các thành phần và đường đi của dữ liệu

```
┌──────────────────────────── Trình duyệt ────────────────────────────┐
│                                                                     │
│   React app (client/)                         MetaMask              │
│   ├─ api/client.ts ─────── REST + JWT ──┐     giữ private key của   │
│   └─ chain/wallet.ts ── window.ethereum ┼───▶ người chơi, ký và gửi │
│                                         │     giao dịch             │
└─────────────────────────────────────────┼──────────────┬────────────┘
                                          │              │ JSON-RPC
                                          ▼              ▼
                          ┌───────────────────────┐   ┌─────────────────────────┐
                          │ Go API (server/)      │   │ Blockchain (Polygon)    │
                          │ - luật chơi, mô phỏng │   │                         │
                          │ - đăng nhập, JWT      │──▶│ contract BaoFish        │
                          │ - ký voucher (minter) │RPC│ (chain/contracts/)      │
                          │ - đọc chain để đối    │chỉ│ ai sở hữu token nào,    │
                          │   chiếu               │đọc│ genes của từng token    │
                          └───────────┬───────────┘   └─────────────────────────┘
                                      ▼
                                ┌──────────┐
                                │ Postgres │  mọi dữ liệu game
                                └──────────┘
```

Ba đường liên lạc, mỗi đường một loại niềm tin:

| Đường | Giao thức | Mang gì | Ai trả phí |
| --- | --- | --- | --- |
| Client ↔ API | REST, header `Authorization: Bearer <JWT>` | Mọi hành động trong game, xin voucher, báo đã mint | Không có phí |
| Client ↔ MetaMask ↔ chain | EIP-1193 (`window.ethereum`), JSON-RPC | Chữ ký đăng nhập, giao dịch mint | Người chơi trả gas cho giao dịch mint |
| API → chain | JSON-RPC qua `BLOCKCHAIN_RPC` | Chỉ đọc: `ownerOf`, `balanceOf`, `tokenOfOwnerByIndex`, receipt | Miễn phí |

### 4.3 Ba thư mục, ba ngôn ngữ

| Thư mục | Ngôn ngữ | Vai trò blockchain |
| --- | --- | --- |
| [chain/](chain/) | Solidity + TypeScript (Hardhat) | Contract `BaoFish`, test, script deploy. Đây là thứ được đưa lên blockchain |
| [server/](server/) | Go | Xác minh chữ ký đăng nhập, ký voucher, đọc chain, phục vụ metadata |
| [client/](client/) | TypeScript (React) | Gọi ví của người chơi, gửi giao dịch mint, hiển thị trạng thái |

### 4.4 Trạng thái on-chain của một con cá

Mỗi con cá trong API có một object `chain` (kiểu `FishChain` trong [client/src/api/types.ts](client/src/api/types.ts)):

```ts
chain: {
  status: "offchain" | "pending" | "minted",
  token_id: "12",              // chuỗi số; rỗng khi còn offchain
  contract_address: "0x...",
  chain_id: 80002,
  mint_tx_hash: "0x...",       // rỗng nếu server tự thấy token khi đồng bộ mà không được báo giao dịch
  minted_at: "2026-12-22T10:00:00Z" | null,
  mint_deadline: "2026-12-22T10:15:00Z" | null   // chỉ có khi pending: hạn của voucher mới nhất
}
```

Máy trạng thái:

```
                 xin voucher                      giao dịch thành công
                 POST /fish/:id/mint/voucher      + POST /fish/:id/mint/confirm
   ┌──────────┐ ───────────────────────────▶ ┌─────────┐ ─────────────────────▶ ┌────────┐
   │ offchain │                              │ pending │                        │ minted │
   └──────────┘ ◀─────────────────────────── └─────────┘                        └────────┘
                 voucher hết hạn mà token                                        không có
                 chưa xuất hiện on-chain                                         đường quay lại
                 (dọn dẹp khi đồng bộ)
```

Ý nghĩa của từng trạng thái đối với luật chơi:

| Trạng thái | Chăm sóc, sinh sản | Bán ở chợ ngọc trai | Ai quyết định chủ sở hữu |
| --- | --- | --- | --- |
| `offchain` | Được | Được | Database |
| `pending` | Được | **Không** | Database (tạm thời) |
| `minted` | Được | **Không**, bán qua ví hoặc marketplace NFT | Blockchain |

Vì sao cá `pending` không được bán bằng ngọc trai: lúc đó đang tồn tại một voucher hợp lệ. Nếu cho bán, người chơi có thể bán con cá lấy ngọc trai rồi vẫn dùng voucher mint nó về ví mình, tức là một con cá "tiêu hai lần". Chặn ở tầng luật chơi là cách đơn giản nhất.

Vì sao cá `minted` không bán được bằng ngọc trai: quyền sở hữu nằm trên chain. Server không thể chuyển token thay người chơi, nên một giao dịch ngọc trai trong database sẽ làm database và chain lệch nhau.

---

## 5. Luồng 1: đăng nhập bằng ví

### 5.1 Vấn đề cần giải

Bản đầu của dự án xác thực bằng header `X-Wallet-Address: 0x...`. Ai cũng gõ được địa chỉ của người khác vào header, nên thực chất đó không phải xác thực. Câu hỏi cần trả lời là: **làm sao server biết người đang gọi API thật sự nắm private key của địa chỉ đó**, mà không bắt họ gửi private key?

Câu trả lời là chữ ký số (mục 2.3): server đưa một thông điệp ngẫu nhiên, ví ký nó, server kiểm tra chữ ký. Mẫu này có tên là "Sign-In with Ethereum" (chuẩn EIP-4361).

### 5.2 Trình tự

```
Người chơi     React (state/store.ts)        MetaMask                  Go API
    │ bấm "Connect wallet"  │                    │                        │
    │──────────────────────▶│ eth_requestAccounts│                        │
    │                       │───────────────────▶│ popup: cho phép trang  │
    │                       │◀───── address ─────│ xem địa chỉ            │
    │                       │                    │                        │
    │                       │ POST /auth/nonce { wallet_address } ───────▶│ sinh nonce ngẫu nhiên,
    │                       │◀──────────── { message, nonce, expires_at } │ lưu DB, hạn 5 phút
    │                       │                    │                        │
    │                       │ personal_sign(message)                      │
    │                       │───────────────────▶│ popup: hiện nguyên văn │
    │                       │◀──── signature ────│ thông điệp. MIỄN PHÍ   │
    │                       │                    │                        │
    │                       │ POST /auth/verify { wallet_address, signature } ─▶│ lấy thông điệp đã lưu,
    │                       │                    │                        │ ecrecover(chữ ký) == địa chỉ?
    │                       │                    │                        │ nonce đúng và còn hạn?
    │                       │◀──────────── { token (JWT), snapshot } ─────│ xoá nonce, cấp JWT
    │                       │ lưu token vào localStorage                  │
```

Thông điệp người chơi nhìn thấy trong popup của ví:

```
Bao for Fish wants you to sign in with your wallet:
0x70997970C51812dc3A010C7d01b50e0d17dc79C8

Sign this message to prove you own this wallet. It costs no gas and sends no transaction.

URI: https://fish.b4f.site
Chain ID: 80002
Nonce: 8f3c1e0a9b7d4c2155d0a91be7c3f604
Issued At: 2026-12-22T10:00:00Z
```

### 5.3 Vì sao mỗi chi tiết tồn tại

| Chi tiết | Chống lại điều gì |
| --- | --- |
| **Nonce** ngẫu nhiên, dùng một lần | Replay: kẻ nghe lén được chữ ký cũ cũng không đăng nhập lại được, vì nonce đã bị xoá |
| Hạn 5 phút | Thu hẹp khoảng thời gian một thông điệp chưa dùng còn giá trị |
| Dòng `URI` và tên ứng dụng | Phishing: người chơi thấy mình đang ký cho trang nào. Chữ ký cho trang khác không khớp thông điệp của ta |
| `Chain ID` | Chữ ký không dùng lại được cho một bản triển khai trên mạng khác |
| Câu "costs no gas and sends no transaction" | Giúp người mới yên tâm đây không phải giao dịch |
| Server kiểm tra chữ ký trên chính thông điệp nó đã lưu cùng nonce | Client không gửi lại nội dung thông điệp, nên không thể tự bịa ra một thông điệp khác để ký |

Sau khi xác minh, server cấp **JWT**: một chuỗi do server ký bằng `JWT_SECRET`, chứa id người chơi và hạn dùng. Client lưu nó trong `localStorage` (khoá `bao-fish-token`) và gửi kèm mọi request. JWT là cơ chế web thông thường; phần blockchain chỉ nằm ở bước chứng minh ban đầu.

### 5.4 Khách và ví

- Mở game lần đầu: client tự gọi `POST /auth/guest`. Server tạo một người chơi khách (`is_guest: true`) kèm bể cá mẫu và cấp JWT. Không cần ví.
- Khi khách kết nối ví: request `POST /auth/verify` mang theo JWT của khách. Nếu ví chưa có tài khoản, server **nâng cấp chính tài khoản khách** thành tài khoản ví, giữ nguyên bể cá và tiến trình. Nếu ví đã có tài khoản, server đăng nhập vào tài khoản đó.
- Khách không mint được. Các endpoint chain trả `403 WALLET_REQUIRED`.

### 5.5 Code nằm ở đâu

| Bước | File |
| --- | --- |
| Nút "Connect wallet" và điều phối cả luồng | `signInWithWallet()` trong [client/src/state/store.ts](client/src/state/store.ts) |
| Gọi ví: `connectWallet()`, `signMessage()` | [client/src/chain/wallet.ts](client/src/chain/wallet.ts) |
| Gọi API: `requestWalletChallenge()`, `verifyWallet()` | [client/src/api/client.ts](client/src/api/client.ts) |
| Sinh nonce, dựng thông điệp, `ecrecover`: `NewNonce()`, `ChallengeMessage()`, `VerifyPersonalSign()` | [server/internal/auth/wallet.go](server/internal/auth/wallet.go) |
| Lưu nonce, kiểm tra hạn, đốt nonce, nâng cấp khách: `WalletChallenge()`, `VerifyWallet()` | [server/internal/service/auth_service.go](server/internal/service/auth_service.go) |
| Ký và kiểm tra JWT: `Issue()`, `Parse()` | [server/internal/auth/token.go](server/internal/auth/token.go) |
| Middleware đọc JWT cho mọi request (`RequireAuth()`), và chặn khách ở các endpoint chain (`RequireWalletKeeper()`) | [server/internal/middleware/auth.go](server/internal/middleware/auth.go) |

Phép kiểm tra cốt lõi phía server, viết gọn:

```go
// EIP-191: băm thông điệp kèm tiền tố "\x19Ethereum Signed Message:\n<độ dài>"
hash := accounts.TextHash([]byte(message))
// chữ ký 65 byte = r (32) ‖ s (32) ‖ v (1); MetaMask trả v = 27 hoặc 28
sig[64] -= 27
pub, err := crypto.SigToPub(hash, sig)        // ecrecover
signer := crypto.PubkeyToAddress(*pub)
ok := strings.EqualFold(signer.Hex(), claimedAddress)
```

---

## 6. Luồng 2: mint cá thành NFT

### 6.1 Ba cách mint, và vì sao chọn voucher

| Cách | Ai gửi giao dịch và trả gas | Vấn đề |
| --- | --- | --- |
| A. Server mint hộ | Server | Server phải giữ một ví **có tiền** và trả phí cho mọi lần mint. Người chơi spam mint là server tốn tiền. Khoá bị lộ thì mất tiền |
| B. Ai cũng tự mint được | Người chơi | Không kiểm soát được gì: ai cũng mint được token với id và genes bịa ra, không tương ứng con cá nào trong game |
| **C. Voucher (lazy mint)** | Người chơi | Server chỉ *ký* một phiếu cho phép. Người chơi tự gửi giao dịch kèm phiếu. Contract kiểm tra chữ ký |

Cách C giữ được cả hai điều: server quyết định *cái gì* được mint (đúng con cá, đúng DNA, đúng người nhận), còn người chơi trả phí cho *việc* mint. Khoá minter của server không cần giữ đồng nào.

### 6.2 Voucher gồm những gì

```solidity
struct MintVoucher {
    address to;        // ví nhận NFT, là ví của người chơi đang đăng nhập
    uint256 tokenId;   // bằng đúng id của con cá trong database
    uint256 genes;     // DNA 256 bit của con cá
    uint256 deadline;  // thời điểm hết hạn, tính bằng giây Unix
}
```

Mỗi trường chặn một kiểu lạm dụng:

| Trường | Chặn điều gì |
| --- | --- |
| `to` | Người khác lấy được voucher cũng chỉ mint được **về ví của chủ cá**. Họ chỉ có thể trả gas hộ |
| `tokenId` | Mỗi token chỉ tồn tại một lần. Dùng lại voucher lần hai thì contract từ chối vì token đã có. Đây là cơ chế chống replay, không cần lưu thêm nonce |
| `genes` | Không ai sửa được DNA giữa đường: sửa một bit là chữ ký không còn khớp |
| `deadline` | Voucher bỏ quên không sống mãi. Mặc định 15 phút (biến `MINT_VOUCHER_TTL`) |

Voucher được ký theo **EIP-712** với domain:

```
name              = "BaoFish"
version           = "1"
chainId           = 80002 (hoặc 31337 khi chạy local)
verifyingContract = địa chỉ contract BaoFish
```

Nhờ domain, một voucher ký cho testnet không dùng được trên mainnet, và voucher ký cho contract này không dùng được với contract khác.

### 6.3 EIP-712 băm dữ liệu thế nào

Chữ ký được tạo trên một giá trị băm 32 byte gọi là **digest**. Cả server (Go) lẫn contract (Solidity) phải tính ra đúng cùng một digest, lệch một byte là chữ ký vô hiệu. Công thức:

```
typeHash        = keccak256("MintVoucher(address to,uint256 tokenId,uint256 genes,uint256 deadline)")
structHash      = keccak256(abi.encode(typeHash, to, tokenId, genes, deadline))

domainTypeHash  = keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)")
domainSeparator = keccak256(abi.encode(domainTypeHash, keccak256("BaoFish"), keccak256("1"), chainId, verifyingContract))

digest          = keccak256(0x19 ‖ 0x01 ‖ domainSeparator ‖ structHash)
signature       = sign(digest, MINTER_PRIVATE_KEY)        // 65 byte: r ‖ s ‖ v
```

`abi.encode` đệm mỗi giá trị thành đúng 32 byte rồi nối lại. `keccak256` là hàm băm của Ethereum.

**Ví dụ tính tay với số thật.** Repo có sẵn một bộ số mẫu ở [chain/fixtures/voucher-vector.json](chain/fixtures/voucher-vector.json). Cả test của contract lẫn test của server đều phải tính ra đúng các giá trị này, nên nó là "đáp án" chung cho hai ngôn ngữ. Đầu vào:

```
domain   name "BaoFish", version "1", chainId 31337,
         verifyingContract 0x5FbDB2315678afecb367f032d93F642f64180aa3
voucher  to       0x70997970C51812dc3A010C7d01b50e0d17dc79C8
         tokenId  42
         genes    0x00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff
         deadline 1900000000
```

Bước 1, `abi.encode(typeHash, to, tokenId, genes, deadline)` cho ra 5 ô, mỗi ô đúng 32 byte (64 ký tự hex):

```
8e957012755b80d046baab633cd8854b172d0b183ac4d2260838e956213d973d   typeHash
00000000000000000000000070997970c51812dc3a010c7d01b50e0d17dc79c8   to: 20 byte, đệm 12 byte 0 phía trước
000000000000000000000000000000000000000000000000000000000000002a   tokenId: 42 = 0x2a
00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff   genes: đã đủ 32 byte
00000000000000000000000000000000000000000000000000000000713fb300   deadline: 1900000000 = 0x713fb300
```

Bước 2, băm 160 byte đó:

```
structHash      = 0xd4953aa634cc74355a52d862a2410821976d23076c40c527eb1d6b1ff62236c1
```

Bước 3, làm tương tự với domain (chuỗi `name` và `version` được băm trước rồi mới xếp vào ô):

```
domainSeparator = 0x5364a99bec0356ab9df352b9a168afd1294712918e0fdfdf2114e5a4124f1d40
```

Bước 4, nối 2 byte `0x1901` với hai giá trị trên (tổng 66 byte) rồi băm:

```
digest          = 0x98908f43c27997c8e5344e75aa1817c25766a0776806e5de4ff02158d924bb36
```

Bước 5, ký digest bằng khoá minter. Bộ số mẫu dùng khoá của tài khoản Hardhat #1, một **khoá thử công khai** mà ai cũng biết, chỉ dùng trên máy:

```
r = 0x1e2e986ada7b8f63ae3a9040fe5b619fcb2076f31f40175565bba63d59471c6e
s = 0x35c6065119b630134b9bcbd7ae536fb7828f19134aed4a471a1d3dd49baa340d
v = 27 (0x1b)
signature = r ‖ s ‖ v   (65 byte, 130 ký tự hex sau "0x")
```

Đổi `tokenId` từ 42 thành 43 và làm lại: `structHash` đổi hoàn toàn, `digest` đổi hoàn toàn, chữ ký cũ không còn khớp. Đó là lý do không ai sửa được voucher sau khi server đã ký.

Hai cái bẫy khi tự viết phần ký ở ngôn ngữ khác:

- **`v` phải là 27 hoặc 28.** Thư viện `go-ethereum` (`crypto.Sign`) trả byte cuối là 0 hoặc 1. Server phải cộng thêm 27, nếu không contract trả `InvalidSigner`.
- **Chuỗi kiểu phải đúng từng ký tự.** `"MintVoucher(address to,uint256 tokenId,...)"` không có dấu cách sau dấu phẩy. Thêm một dấu cách là `typeHash` khác, mọi chữ ký đều sai.

Muốn tự kiểm tra, chạy `npm run vector` trong `chain/` để sinh lại file mẫu, hoặc gọi hàm `hashVoucher()` của contract (mục 9.5): nó trả về đúng `digest` mà contract sẽ kiểm tra.

### 6.4 Trình tự

```
React (trang Wallet)              Go API                       MetaMask              Contract BaoFish
   │                                │                             │                         │
 1 │ POST /fish/12/mint/voucher ───▶│ người chơi có ví thật?      │                         │
   │                                │ cá số 12 là của họ?         │                         │
   │                                │ chưa mint, không đang bán?  │                         │
   │                                │ ký EIP-712 bằng khoá minter │                         │
   │◀─── { voucher, signature } ────│ status = "pending"          │                         │
   │                                │                             │                         │
 2 │ contract.mintWithVoucher(voucher, signature) ───────────────▶│ popup: phí gas ước tính │
   │                                │                             │──── giao dịch ─────────▶│ còn hạn (deadline)?
   │                                │                             │                         │ ecrecover: người ký có MINTER_ROLE?
   │                                │                             │                         │ token 12 chưa tồn tại?
   │                                │                             │                         │ genesOf[12] = genes
   │                                │                             │                         │ _safeMint(to, 12)
   │◀──────────────── tx hash, rồi receipt ───────────────────────│◀──── receipt ───────────│ event FishMinted(to, 12, genes)
   │                                │                             │                         │
 3 │ POST /fish/12/mint/confirm ───▶│ eth_getTransactionReceipt: thành công?                │
   │      { tx_hash }               │ receipt có log FishMinted(ví, 12) của đúng contract?  │
   │                                │ eth_call ownerOf(12) ─────────────────────────────────▶│
   │◀─── { snapshot, outcome } ─────│ status = "minted", token_id = "12", ghi nhật ký       │
```

Người chơi thấy ba bước này được đánh số trong hộp thoại mint ở trang Wallet, kèm trạng thái của từng bước.

### 6.5 Spec hai endpoint

**`POST /api/v1/fish/:id/mint/voucher`**. Cần JWT của tài khoản ví.

Điều kiện: chain đã bật; người gọi không phải khách; con cá thuộc về người gọi; cá không đang rao bán; trạng thái là `offchain` hoặc `pending` (xin lại voucher khi cái cũ hết hạn là hợp lệ).

Khi cấp voucher, server ghi lại hạn của nó vào con cá (cột `mint_deadline`) và chuyển cá sang `pending`. Trong `voucher`, địa chỉ `to` luôn viết thường.

```json
{
  "success": true,
  "data": {
    "voucher": {
      "to": "0x70997970c51812dc3a010c7d01b50e0d17dc79c8",
      "token_id": "12",
      "genes": "7719472615821079694904732333912527190217998977709370935963838933860875309329",
      "deadline": "1798000000"
    },
    "signature": "0x…130 ký tự hex…",
    "contract_address": "0x5FbDB2315678afecb367f032d93F642f64180aa3",
    "chain_id": 31337
  }
}
```

Các số `uint256` đi dưới dạng **chuỗi thập phân**, vì JavaScript `number` không chứa nổi 256 bit. Client đổi sang `BigInt` trước khi gọi contract.

**`POST /api/v1/fish/:id/mint/confirm`** với body `{ "tx_hash": "0x..." }`.

Server không tin lời client. Nó tự hỏi blockchain ba điều, và cả ba phải đúng thì cá mới chuyển sang `minted`:

1. Giao dịch đã vào block và **thành công** (`eth_getTransactionReceipt`, `status = 1`).
2. Receipt chứa log `FishMinted(to, tokenId, genes)` do **đúng contract của game** phát ra, với `tokenId` là con cá này, `to` là ví của người gọi và `genes` đúng bằng DNA của con cá trong database. Thiếu bước này thì hash của bất kỳ giao dịch thành công nào cũng lọt qua, và database sẽ lưu sai giao dịch mint. So cả `genes` là để phát hiện trường hợp contract và database không thuộc về nhau (ví dụ database vừa bị reset còn contract thì không): token mang đúng id nhưng là của một con cá khác.
3. `ownerOf(tokenId)` hiện là ví của người gọi.

Server không kiểm tra giao dịch được gửi tới địa chỉ nào (trường `to` của giao dịch): một relayer trả gas hộ có thể gọi contract gián tiếp, và log ở bước 2 đã đủ chứng minh.

Kết quả trả về là `{ snapshot, outcome }` như mọi hành động khác trong game. Gọi lại `confirm` cho con cá đã `minted` là vô hại: server trả về trạng thái hiện tại và không ghi đè hash giao dịch đã lưu.

Receipt có thể chưa tới node mà server đang hỏi, dù ví đã báo giao dịch xong. Vì vậy server tự hỏi lại trong vài giây trước khi trả `TX_NOT_CONFIRMED`, và client thử lại `confirm` thêm vài lần nữa (`confirmWithPatience()` trong [client/src/pages/wallet/mintFlow.ts](client/src/pages/wallet/mintFlow.ts)).

| Mã lỗi | HTTP | Nghĩa |
| --- | --- | --- |
| `CHAIN_DISABLED` | 503 | Server chưa cấu hình RPC, địa chỉ contract hoặc khoá minter |
| `WALLET_REQUIRED` | 403 | Đang là khách. Kết nối ví trước |
| `NOT_FOUND` | 404 | Không có con cá đó, hoặc không phải của bạn |
| `FISH_BUSY` | 409 | Xin voucher cho con cá đang rao bán ở chợ. Gỡ tin rao trước |
| `ALREADY_MINTED` | 409 | Xin voucher cho con cá đã là NFT |
| `TX_NOT_CONFIRMED` | 409 | Giao dịch chưa vào block. Đợi vài giây rồi gọi lại `confirm` |
| `TX_FAILED` | 409 | Giao dịch đã vào block nhưng bị contract từ chối (revert). Chờ thêm không giúp gì: bắt đầu lại từ bước xin voucher |
| `MINT_MISMATCH` | 409 | Giao dịch đó không mint con cá này về ví của bạn |
| `CHAIN_UNAVAILABLE` | 502 | Server không hỏi được RPC (mạng lỗi, RPC quá tải). Thử lại sau |

### 6.6 Khi có sự cố

| Tình huống | Điều xảy ra | Cách xử lý |
| --- | --- | --- |
| Người chơi đóng popup của ví | Không có gì được gửi. Cá ở `pending` | Bấm "Finish minting" để thử lại |
| Voucher quá hạn | Contract từ chối với lỗi `VoucherExpired` | Xin voucher mới (bước 1) |
| Ví đang ở mạng khác | Client gọi `wallet_switchEthereumChain` trước khi gửi | `ensureChain()` trong `wallet.ts` |
| Ví không đủ coin trả gas | Ví báo lỗi trước khi gửi | Nạp coin (faucet trên testnet) |
| Giao dịch đã gửi nhưng người chơi đóng tab trước bước 3 | Token **đã tồn tại** on-chain, database vẫn `pending` | Trình duyệt nhớ hash giao dịch (`pendingMints.ts`) nên lần sau hộp thoại mint đề nghị xác nhận lại đúng giao dịch đó. Nếu không còn hash (đổi máy, xoá dữ liệu trình duyệt), lần đồng bộ kế tiếp (Phần 7) thấy token và đánh dấu `minted` |
| Người chơi bấm "Finish minting" cho một con cá thật ra đã mint xong | Một voucher mới chỉ dẫn tới giao dịch bị contract từ chối, vì token đã tồn tại | Trước khi xin voucher cho cá `pending`, client gọi đồng bộ trước (`alreadyMintedOnChain()` trong `mintFlow.ts`). Nếu token đã ở trong ví, cá chuyển thẳng sang `minted` và không có giao dịch nào được gửi |
| Giao dịch vào block nhưng bị contract từ chối | `confirm` trả `TX_FAILED` | Client bỏ hash đó và lần thử lại bắt đầu từ một voucher mới |
| Người chơi xin voucher rồi bỏ đi, không gửi giao dịch | Cá kẹt ở `pending`, không rao bán được | Sau khi voucher hết hạn thêm 10 phút dự phòng, lần đồng bộ kế tiếp kiểm tra token không tồn tại on-chain rồi trả cá về `offchain` |
| Hai người cùng gửi một voucher | Giao dịch đầu thành công; giao dịch sau bị từ chối vì token đã tồn tại. Token vẫn về đúng `voucher.to` | Không cần làm gì |

### 6.7 Code nằm ở đâu

| Bước | File |
| --- | --- |
| Hộp thoại mint ba bước | [client/src/pages/wallet/](client/src/pages/wallet/) |
| `requestMintVoucher()`, `confirmMint()` | [client/src/api/client.ts](client/src/api/client.ts) |
| `ensureChain()`, `mintFish()`: gọi contract qua ví | [client/src/chain/wallet.ts](client/src/chain/wallet.ts) |
| Ký voucher EIP-712 bằng khoá minter | `MintVoucher()` trong [server/internal/service/mint_service.go](server/internal/service/mint_service.go); phép băm và ký nằm ở [server/internal/chain/voucher.go](server/internal/chain/voucher.go) |
| Xác minh receipt và `ownerOf` | `ConfirmMint()` và `verifyMint()` trong [server/internal/service/mint_service.go](server/internal/service/mint_service.go); đọc receipt và log ở [server/internal/chain/erc721.go](server/internal/chain/erc721.go) |
| `mintWithVoucher()` | [chain/contracts/BaoFish.sol](chain/contracts/BaoFish.sol) |

---

## 7. Luồng 3: đồng bộ quyền sở hữu

### 7.1 Vấn đề

Sau khi mint, người chơi có thể chuyển con cá cho ví khác bằng MetaMask, hoặc bán nó trên một marketplace NFT. Game **không được báo** về những việc đó, vì chúng xảy ra hoàn toàn trên chain. Database sẽ sai cho tới khi ta đọc lại.

### 7.2 Hai cách giải

| Cách | Hoạt động | Đánh đổi |
| --- | --- | --- |
| **Indexer** | Một tiến trình chạy nền nghe mọi event `Transfer` của contract và cập nhật database ngay | Gần thời gian thực. Nhưng phải vận hành thêm một dịch vụ, xử lý reorg, bù khi bị gián đoạn |
| **Hỏi khi cần** (dự án dùng) | Khi người chơi đăng nhập hoặc bấm "Check on-chain ownership", server hỏi contract: ví này đang giữ những token nào? | Đơn giản, không có tiến trình nền. Nhưng không tức thời |

Cách thứ hai cần contract trả lời được câu "liệt kê token của một ví". Đó là lý do contract kế thừa `ERC721Enumerable` (mục 3.2). Cái giá là mỗi lần mint và transfer tốn thêm gas để duy trì danh sách; trên Polygon khoản này không đáng kể.

### 7.3 Thuật toán của `POST /api/v1/chain/sync`

```
W = ví của người chơi
n = balanceOf(W)
onChain = { tokenOfOwnerByIndex(W, i) | i = 0..n-1 }

1. Với mỗi tokenId trong onChain:
     cá = con cá có id = tokenId trong database
     nếu không có con cá nào như vậy        → bỏ qua, ghi một cảnh báo
     nếu genesOf(tokenId) khác genes của cá → bỏ qua, ghi một cảnh báo (token không phải của database này)
     nếu cá chưa ở trạng thái minted        → đánh dấu minted (trường hợp đóng tab giữa chừng)
     nếu cá đang thuộc người khác           → chuyển về bể của người chơi này, ghi nhật ký "transfer"

2. Với mỗi con cá minted mà database ghi là của người chơi, nhưng không có trong onChain:
     chủ mới = ownerOf(tokenId)
     nếu token không tồn tại                → giữ nguyên, ghi một cảnh báo
     nếu chủ mới vẫn là ví này              → giữ nguyên (ví vừa nhận lại token giữa hai lần đọc)
     nếu genesOf(tokenId) khác genes của cá → giữ nguyên, ghi một cảnh báo
     nếu chủ mới có tài khoản trong game    → chuyển cá sang bể của họ, ghi nhật ký cho cả hai
     ngược lại                              → cá rời bể, do "nhà giữ hộ" trông cho tới khi chủ mới đăng nhập

3. Với mỗi con cá pending đã quá hạn voucher hơn 10 phút:
     nếu ownerOf(tokenId) nói token không tồn tại → trả về offchain
     nếu token tồn tại nhưng mang genes khác      → trả về offchain, ghi một cảnh báo
     nếu token tồn tại và đúng genes              → xử lý như bước 1 hoặc bước 2
```

Vài điều thuật toán cố ý làm:

- **Thà bỏ qua còn hơn đoán.** Token lạ, DNA không khớp hay token "biến mất" đều là dấu hiệu môi trường lệch nhau (ví dụ database bị reset trong khi contract vẫn còn, hoặc node local vừa khởi động lại). Server không tự sửa những trường hợp đó; nó báo cảnh báo trong kết quả đồng bộ và để nguyên dữ liệu.
- **10 phút dự phòng** ở bước 3 là để bù chênh lệch đồng hồ giữa server và blockchain. Nếu trả cá về `offchain` quá sớm, người chơi có thể rao bán nó bằng ngọc trai rồi vẫn kịp dùng voucher cũ để mint.
- **Luôn so DNA trước khi chuyển cá.** Token chỉ được coi là "con cá này" khi `genesOf(tokenId)` trùng DNA trong database. Nếu không so, một token lạ mang cùng id (ví dụ token do `npm run mint:local` tạo ra) có thể kéo một con cá không liên quan ra khỏi bể của chủ nó.
- **Cá `pending` gặp token lạ thì được trả về `offchain`.** Id của nó đã bị một token khác chiếm nên nó không bao giờ mint được trên contract này, và voucher của nó cũng đã hết hạn. Để nó kẹt ở `pending` thì người chơi không bao giờ rao bán được nó nữa.
- **"Nhà giữ hộ"** là một tài khoản hệ thống, tên trong game là "Bao's Holding Tank". Cá ở đó không đói, không ốm và không chết, vì bể của tài khoản hệ thống không được mô phỏng. Khi chủ mới kết nối ví, bước 1 thấy token trong ví của họ và chuyển cá từ nhà giữ hộ sang bể của họ.
- **Đăng nhập bằng ví cũng chạy thuật toán này**, với giới hạn 3 giây. Nếu RPC chậm hoặc lỗi, server chỉ ghi log và cho đăng nhập bình thường. Cảnh báo chỉ hiện khi người chơi tự bấm nút đồng bộ.
- **Đọc chain xong mới mở transaction database.** Server không giữ khoá database trong lúc chờ mạng. Vì giữa hai bước có một khoảng thời gian, lúc ghi server kiểm tra lại từng con cá và bỏ qua những gì không còn khớp.
- Cả lần đồng bộ chạy trong một giới hạn thời gian tổng (20 giây). Hết giờ thì server trả `CHAIN_UNAVAILABLE` và không thay đổi gì.

Vì `tokenId` bằng đúng id của con cá trong database, bước đối chiếu không cần bảng ánh xạ nào.

### 7.4 Ví dụ

| Sự kiện ngoài game | Sau khi đồng bộ |
| --- | --- |
| An chuyển cá #12 cho ví của Bình bằng MetaMask. Bình đã chơi game | Cá #12 rời bể của An và xuất hiện trong bể của Bình. Cả hai có dòng nhật ký |
| An bán cá #12 trên marketplace cho một ví chưa từng chơi | Cá #12 rời bể của An. Khi chủ mới mở game và kết nối ví, cá vào bể của họ |
| An mint xong nhưng mất mạng trước bước xác nhận | Cá #12 chuyển từ `pending` sang `minted` |

### 7.5 Giới hạn nên biết

- Không tức thời: cần đăng nhập lại hoặc bấm đồng bộ.
- Mỗi lần đồng bộ tốn ít nhất `n + 1` lệnh RPC cho ví có `n` token (thêm một `genesOf` cho mỗi token mới gặp; một `ownerOf` và một `genesOf` cho mỗi con cá đã rời ví hoặc đang `pending` quá hạn). Server từ chối liệt kê ví giữ hơn 500 token (lỗi `TOO_MANY_TOKENS`, HTTP 409). Khi quy mô lớn nên chuyển sang indexer (Phần 14).
- Liệt kê token không phải thao tác nguyên tử: nếu ví nhận hoặc chuyển token đúng lúc đang đọc, server phát hiện danh sách đổi giữa chừng và tự đọc lại, tối đa ba lần, rồi mới trả `CHAIN_UNAVAILABLE` kèm lời nhắn thử lại.
- RPC có cân bằng tải đôi khi trả lời từ một block cũ hơn vài giây. Ngay sau khi mint, `ownerOf` có thể chưa thấy token; `confirm` khi đó trả `TX_NOT_CONFIRMED` và client thử lại.
- Cá về bể qua đồng bộ có thể làm bể vượt sức chứa. Chain quyết định quyền sở hữu nên game không từ chối; game chỉ cảnh báo bể quá tải.

Code: `SyncChain()` trong [server/internal/service/chain_sync.go](server/internal/service/chain_sync.go). `planSync()` đọc chain và quyết định cần đổi gì; `applySync()` ghi các thay đổi trong một transaction. Mỗi nhánh của thuật toán có một test trong [server/internal/service/chain_sync_test.go](server/internal/service/chain_sync_test.go).

---

## 8. Luồng 4: metadata cho ví và marketplace

Khi một ví hoặc marketplace muốn hiển thị token #12, nó gọi `tokenURI(12)` trên contract. Contract trả về `baseURI + "12"`. `baseURI` được đặt lúc deploy và admin đổi được bằng `setBaseURI()`. Với dự án:

```
baseURI     = <PUBLIC_API_URL>/metadata/fish/
tokenURI(12) = https://fish.b4f.site/api/v1/metadata/fish/12
```

Server phục vụ hai endpoint công khai, không cần đăng nhập và **không bọc trong envelope** `{success, data}` của API (vì marketplace mong JSON thuần theo chuẩn):

| Endpoint | Trả về |
| --- | --- |
| `GET /api/v1/metadata/fish/:tokenId` | JSON metadata chuẩn ERC-721: `name`, `description`, `image`, `external_url`, `attributes` |
| `GET /api/v1/metadata/fish/:tokenId/image.svg` | Ảnh SVG của con cá, vẽ từ màu sắc trong DNA |

Tên token có dạng `<tên cá> #<id>`, ví dụ `Bao #12`. `external_url` trỏ tới trang của con cá trên game (`<FRONTEND_URL>/fish/12`; nếu `FRONTEND_URL` liệt kê nhiều origin thì dùng origin đầu tiên).

`attributes` gồm hai nhóm:

- Bất biến, suy ra từ DNA: Species, Body, Pattern, Fin, Sex, Generation, Genes.
- Thay đổi theo game: Level, Life stage, Rarity.

Server chỉ trả metadata cho cá đang ở trạng thái `pending` hoặc `minted`. Với id không có trong database, hoặc cá chưa từng được cấp voucher, cả hai endpoint trả `404`: cá off-chain không phải là NFT nên không có metadata NFT. `tokenId` phải là số thập phân không có số 0 đứng đầu.

Hai endpoint này vẫn hoạt động khi minting bị tắt, vì token đã mint không biến mất theo cấu hình của server. Chúng trả kèm `Access-Control-Allow-Origin: *` (ví chạy trong trình duyệt cần đọc được) và `Cache-Control: public, max-age=60`.

Ảnh SVG được vẽ bằng đúng bộ hình dạng và nét vẽ mà game dùng: [server/internal/chain/shapes.go](server/internal/chain/shapes.go) là bản Go của [client/src/fish/shapes.ts](client/src/fish/shapes.ts) (các đường viền), [server/internal/chain/art.go](server/internal/chain/art.go) là bản Go của [client/src/fish/fishArt.ts](client/src/fish/fishArt.ts) (mắt, mang, vảy, sọc, đốm, tia vây, tông màu của vây), và `svg.go` vẽ lại đúng từng phần tử của `FishSprite` phía client. Test so từng đường nét và toàn bộ hình vẽ với client; sau khi sửa `FishSprite.tsx` hoặc `fishArt.ts` phải chạy lại `node server/internal/chain/testdata/golden.cjs` (từ thư mục gốc) rồi chỉnh `svg.go`, `art.go` cho khớp, nếu không test sẽ báo lỗi. Ảnh phụ thuộc cả trạng thái game: cá bột vẽ nhỏ hơn cá trưởng thành, nên ảnh thay đổi khi cá lớn.

Lưu ý vận hành:

- `PUBLIC_API_URL` phải là địa chỉ **công khai trên internet**. Marketplace không gọi được `localhost`.
- Marketplace cache metadata. Sau khi cá lên level, ảnh và chỉ số trên marketplace chỉ đổi khi cache hết hạn hoặc khi ai đó bấm "refresh metadata".
- Nếu đổi domain, gọi `setBaseURI()` bằng ví admin. Không cần deploy lại.

Code: `TokenMetadata()` và `TokenImage()` trong [server/internal/service/metadata_service.go](server/internal/service/metadata_service.go); JSON được dựng ở [server/internal/chain/metadata.go](server/internal/chain/metadata.go), ảnh ở [server/internal/chain/svg.go](server/internal/chain/svg.go).

---

## 9. Giải phẫu smart contract BaoFish

Toàn bộ phần on-chain của dự án là **một file 160 dòng**: [chain/contracts/BaoFish.sol](chain/contracts/BaoFish.sol). Phần này đọc file đó từ trên xuống. Nên mở file bên cạnh khi đọc.

### 9.1 Đọc Solidity trong hai phút

Solidity trông giống TypeScript có kiểu dữ liệu. Vài từ khoá bạn sẽ gặp trong file:

| Từ khoá | Nghĩa |
| --- | --- |
| `contract X is A, B` | Khai báo contract `X` kế thừa `A` và `B`, giống `class X extends A, B` |
| `address` | Một địa chỉ ví hoặc contract, 20 byte |
| `uint256` | Số nguyên không âm 256 bit. Kiểu số mặc định của EVM |
| `bytes32` | Đúng 32 byte, thường là kết quả của một hàm băm |
| `mapping(K => V)` | Bảng tra khoá → giá trị, lưu vĩnh viễn trên chain. Khoá chưa ghi trả về 0 |
| `struct` | Gom vài trường thành một kiểu, như `type` trong TypeScript |
| `external` / `public` | Hàm gọi được từ bên ngoài (ví, server, contract khác) |
| `internal` / `private` | Hàm chỉ gọi được từ bên trong contract |
| `view` | Hàm chỉ đọc. Gọi miễn phí qua `eth_call`, không cần giao dịch |
| `calldata` / `memory` | Nơi tham số được đặt. `calldata` là đọc thẳng từ dữ liệu giao dịch, rẻ nhất |
| `event` + `emit` | Ghi một dòng log vào receipt của giao dịch. Ứng dụng bên ngoài nghe được |
| `error` + `revert` | Dừng giao dịch với một mã lỗi có tên |
| `constructor` | Chạy đúng một lần, lúc deploy |

Một ý quan trọng hơn mọi từ khoá: **giao dịch là nguyên tử**. Nếu một dòng `revert`, mọi thay đổi mà giao dịch đó đã ghi đều bị huỷ, như `ROLLBACK` trong SQL. Người gửi vẫn mất phí gas cho phần đã chạy.

### 9.2 Contract đứng trên vai ai

```solidity
contract BaoFish is ERC721Enumerable, EIP712, AccessControl {
```

Dự án không tự viết lại chuẩn NFT. Nó kế thừa ba khối của **OpenZeppelin 5.6.1**, bộ thư viện đã được kiểm toán và là chuẩn thực tế của ngành:

| Kế thừa | Cho contract cái gì | Dự án dùng vào việc gì |
| --- | --- | --- |
| `ERC721Enumerable` (gồm cả `ERC721`) | `ownerOf`, `balanceOf`, `transferFrom`, `approve`, `tokenURI`, cộng thêm `totalSupply`, `tokenOfOwnerByIndex`, `tokenByIndex` | Là NFT đúng chuẩn để mọi ví và marketplace hiểu. Phần Enumerable phục vụ luồng đồng bộ (Phần 7) |
| `EIP712` | `_hashTypedDataV4()`: ghép domain với dữ liệu để ra digest | Kiểm tra chữ ký trên voucher (mục 6.3) |
| `AccessControl` | `hasRole`, `grantRole`, `revokeRole`, `renounceRole`, modifier `onlyRole` | Phân quyền admin và minter |

Phần code dự án tự viết chỉ là: voucher, hàm mint, `genesOf`, và base URI.

### 9.3 Contract lưu những gì trên chain

| Dữ liệu | Khai báo ở đâu | Ghi khi nào |
| --- | --- | --- |
| Chủ của từng token, số token của từng ví, quyền approve | Trong `ERC721` | Mint, transfer, approve |
| Danh sách token của từng ví, danh sách mọi token | Trong `ERC721Enumerable` | Mint, transfer |
| Ai giữ role nào | Trong `AccessControl` | Deploy, `grantRole`, `revokeRole` |
| `genesOf[tokenId]`: DNA của từng con cá | Dòng 40 của `BaoFish.sol` | Đúng một lần, lúc mint |
| `_baseTokenURI`: tiền tố của metadata URL | Dòng 43 | Deploy, `setBaseURI` |

Với mỗi con cá, chain chỉ biết hai điều: **ai là chủ** và **DNA là gì**. Tên, level, độ no không có ở đây (xem bảng ở Phần 1).

`genesOf` được khai báo `public`, nên Solidity tự sinh một hàm đọc cùng tên: `genesOf(42)` trả về DNA của token 42. Với token chưa mint nó trả về 0 chứ không báo lỗi, vì vậy muốn biết token có tồn tại hay không thì gọi `ownerOf`.

### 9.4 Hai role và constructor

```solidity
bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");

constructor(address admin, address minter, string memory baseTokenURI)
    ERC721("Bao for Fish", "BAOFISH")
    EIP712("BaoFish", "1")
{
    if (admin == address(0) || minter == address(0)) revert ZeroAddress();

    _grantRole(DEFAULT_ADMIN_ROLE, admin);
    _grantRole(MINTER_ROLE, minter);

    _baseTokenURI = baseTokenURI;
    emit BaseURIUpdated(baseTokenURI);
}
```

Constructor chạy một lần lúc deploy và chốt bốn thứ:

- Tên bộ sưu tập `"Bao for Fish"` và ký hiệu `"BAOFISH"`. Đây là thứ ví và marketplace hiển thị.
- Domain EIP-712: name `"BaoFish"`, version `"1"`. Server phải ký với đúng hai chuỗi này. Chain id và địa chỉ contract được OpenZeppelin tự thêm vào domain.
- Ai là admin, ai là minter. Địa chỉ `0x000…0` bị từ chối, vì trao quyền cho địa chỉ không ai giữ khoá thì contract hỏng vĩnh viễn.
- Base URI ban đầu.

| Role | Ai giữ | Làm được gì | Không làm được gì |
| --- | --- | --- | --- |
| `DEFAULT_ADMIN_ROLE` | Ví admin của bạn (nên là ví cứng hoặc multisig) | Cấp và thu hồi mọi role, đổi base URI | Không lấy được cá của ai, không sửa được `genes`, không mint thẳng |
| `MINTER_ROLE` | Khoá `MINTER_PRIVATE_KEY` trên server | Chữ ký của nó trên voucher được contract chấp nhận | Không chuyển được cá của ai, không đổi được cấu hình, không cần giữ coin |

Tách hai role là có chủ ý. Khoá minter nằm trên một server nối internet nên là khoá dễ lộ nhất. Nếu nó lộ, admin cấp role cho một địa chỉ mới và thu hồi địa chỉ cũ; voucher ký bằng khoá cũ mất hiệu lực ngay ở giao dịch kế tiếp. Không cần deploy lại, không con cá nào bị ảnh hưởng.

### 9.5 `mintWithVoucher` đọc từng dòng

Đây là hàm duy nhất tạo ra NFT. Không có hàm `mint` nào khác, kể cả cho admin.

```solidity
function mintWithVoucher(MintVoucher calldata voucher, bytes calldata signature) external {
    if (block.timestamp > voucher.deadline) revert VoucherExpired();                     // (1)

    (address signer, ECDSA.RecoverError recoverError, ) = ECDSA.tryRecoverCalldata(      // (2)
        _hashVoucher(voucher),
        signature
    );
    if (recoverError != ECDSA.RecoverError.NoError || !hasRole(MINTER_ROLE, signer)) {   // (3)
        revert InvalidSigner();
    }

    genesOf[voucher.tokenId] = voucher.genes;                                            // (4)
    _safeMint(voucher.to, voucher.tokenId);                                              // (5)

    emit FishMinted(voucher.to, voucher.tokenId, voucher.genes);                         // (6)
}
```

| Bước | Dòng code làm gì | Chặn được điều gì |
| --- | --- | --- |
| (1) | So giờ của block với `deadline`. Giờ của block do mạng quyết định, người gửi không tự đặt được | Voucher cũ bị bỏ quên. Voucher còn dùng được trong đúng block có giờ bằng `deadline` |
| (2) | Tính lại digest từ nội dung voucher (`_hashVoucher`, chính là công thức ở mục 6.3), rồi từ digest và chữ ký tìm ra **địa chỉ đã ký** | Không ai phải gửi kèm "tôi là ai". Danh tính người ký được suy ra từ toán học |
| (3) | Chữ ký hỏng thì từ chối. Người ký không giữ `MINTER_ROLE` thì từ chối | Voucher tự chế, voucher bị sửa sau khi ký (sửa một bit là ra một địa chỉ ký khác hẳn), voucher của minter đã bị thu hồi, voucher ký cho chain khác hoặc contract khác |
| (4) | Ghi DNA vào chain | |
| (5) | Tạo token cho `voucher.to`. Nếu `tokenId` đã tồn tại, OpenZeppelin `revert` với `ERC721InvalidSender(address(0))` | Dùng lại voucher. Vì cả giao dịch bị huỷ nên dòng (4) cũng bị huỷ theo: DNA của một token đã mint không bao giờ bị ghi đè |
| (6) | Ghi log `FishMinted` vào receipt | |

Ba chi tiết đáng để ý:

- **Không kiểm tra `msg.sender`.** Ai gửi giao dịch cũng được, vì cá luôn về `voucher.to`. Hôm nay người chơi tự gửi. Sau này có thể thêm một relayer trả gas hộ (Phần 14) mà không cần sửa contract.
- **Không có bảng "voucher đã dùng".** Nhiều contract lưu một `mapping` các nonce đã tiêu để chống dùng lại. Ở đây `tokenId` chính là nonce: token không thể mint hai lần, và contract không có hàm burn nên một id đã mint thì tồn tại mãi.
- **`_safeMint` thay vì `_mint`.** Nếu `voucher.to` là một contract, bản "safe" hỏi contract đó có biết nhận NFT không, và từ chối với `ERC721InvalidReceiver` nếu không. Nhờ vậy cá không bị kẹt vĩnh viễn trong một contract không có cách chuyển ra. Với ví thường (MetaMask) bước này không làm gì.

### 9.6 Các hàm còn lại

Bốn hàm dự án tự viết:

| Hàm | Ai gọi được | Làm gì |
| --- | --- | --- |
| `setBaseURI(newBaseURI)` | Chỉ admin (`onlyRole(DEFAULT_ADMIN_ROLE)`) | Đổi tiền tố metadata cho mọi token cùng lúc. Dùng khi đổi domain của API (Phần 8) |
| `hashVoucher(voucher)` | Ai cũng được, chỉ đọc | Trả về digest mà minter phải ký. Là công cụ gỡ lỗi: nếu server tính ra digest khác với hàm này thì server băm sai |
| `supportsInterface(id)` | Ai cũng được, chỉ đọc | Trả lời "contract này có theo chuẩn X không" (ERC-165). Marketplace gọi nó để nhận ra đây là một NFT |
| `_baseURI()` | Nội bộ | `tokenURI(id)` của OpenZeppelin gọi nó rồi nối thêm id ở dạng thập phân |

Các hàm thừa kế mà dự án thật sự gọi:

| Hàm | Ai gọi | Ở đâu |
| --- | --- | --- |
| `ownerOf(tokenId)` | Server | Xác nhận mint (mục 6.5), đồng bộ (mục 7.3) |
| `balanceOf(owner)`, `tokenOfOwnerByIndex(owner, i)` | Server | Liệt kê token của một ví khi đồng bộ |
| `tokenURI(tokenId)` | Ví, marketplace | Tìm metadata (Phần 8) |
| `transferFrom`, `safeTransferFrom`, `approve`, `setApprovalForAll` | Ví của người chơi, marketplace | Chuyển và bán cá ngoài game |
| `grantRole`, `revokeRole`, `renounceRole` | Ví admin | Xoay vòng khoá minter, chuyển giao quyền admin |

### 9.7 Event và lỗi

Event là thứ block explorer hiển thị và là thứ một indexer sẽ nghe:

| Event | Phát ra khi | Ai dùng |
| --- | --- | --- |
| `Transfer(from, to, tokenId)` | Mint (`from` là `0x0`) và mỗi lần chuyển. Chuẩn ERC-721 | Ví, marketplace, explorer |
| `FishMinted(to, tokenId, genes)` | Mỗi lần mint | Hiện cả DNA ngay trong log của giao dịch |
| `BaseURIUpdated(newBaseURI)` | Deploy và `setBaseURI` | Dấu vết kiểm toán |
| `RoleGranted`, `RoleRevoked` | Thay đổi role | Dấu vết kiểm toán: ai được quyền, từ lúc nào |

Lỗi là thứ MetaMask và client nhận về khi giao dịch bị từ chối:

| Lỗi | Nghĩa | Người chơi nên làm gì |
| --- | --- | --- |
| `VoucherExpired()` | Voucher quá hạn | Xin voucher mới |
| `InvalidSigner()` | Chữ ký hỏng, hoặc không phải của minter hiện tại cho đúng voucher, contract và chain này | Thường là cấu hình sai: `CHAIN_ID`, `CONTRACT_ADDRESS` hoặc `MINTER_PRIVATE_KEY` trên server không khớp với contract đã deploy |
| `ERC721InvalidSender(address(0))` | Con cá này đã được mint | Bấm đồng bộ để game nhận ra |
| `ERC721InvalidReceiver(to)` | Ví nhận là địa chỉ 0 hoặc một contract không nhận được NFT | Dùng ví thường |
| `ERC721NonexistentToken(tokenId)` | Hỏi `ownerOf` hoặc `tokenURI` của token chưa mint | |
| `AccessControlUnauthorizedAccount(account, role)` | Gọi hàm của admin bằng ví không phải admin | |
| `ZeroAddress()` | Deploy với admin hoặc minter là địa chỉ 0 | Sửa tham số deploy |

Lỗi dạng `error Ten()` (custom error) rẻ gas hơn chuỗi thông báo kiểu `require(..., "message")`, và thư viện như ethers giải mã được thành tên lỗi nhờ ABI.

### 9.8 Những thứ contract cố ý không có

Biết một contract **không** làm gì cũng quan trọng như biết nó làm gì.

| Không có | Hệ quả | Vì sao chấp nhận |
| --- | --- | --- |
| Hàm burn (huỷ token) | Cá đã mint thì tồn tại mãi. Game không "xoá" được NFT | Nhờ vậy `tokenId` làm được nonce chống replay, và người chơi không sợ mất cá vì một lỗi của game |
| Hàm pause (tạm dừng) | Không dừng khẩn cấp được việc chuyển NFT | Muốn dừng mint thì thu hồi `MINTER_ROLE`. Dừng cả việc chuyển là quyền lực mà chủ NFT không muốn ai có |
| Nâng cấp (proxy) | Code đã deploy không sửa được. Có lỗi thì phải deploy contract mới và di trú | Đơn giản, dễ kiểm toán. Người chơi tin được rằng luật sẽ không đổi |
| Giới hạn tổng cung | Số NFT không bị chặn trên contract | Số cá do game quyết định. Server chỉ ký voucher cho cá có thật trong database |
| Royalty (ERC-2981) | Không có phí bản quyền khi bán lại | Chưa cần ở giai đoạn này (Phần 14) |
| Mua bán bằng coin | Contract không nhận, không giữ, không chuyển đồng coin nào | Chợ trong game dùng ngọc trai off-chain. Không giữ tiền thì bớt hẳn một lớp rủi ro |

### 9.9 Test, lệnh và ABI

Thư mục [chain/](chain/) là một dự án Node riêng, dùng **Hardhat 3** (bộ công cụ biên dịch, test, chạy node local và deploy) với trình biên dịch Solidity 0.8.39.

| Lệnh (chạy trong `chain/`) | Làm gì |
| --- | --- |
| `npm install` | Cài đặt. Cần Node.js 22.13 trở lên |
| `npm run compile` | Biên dịch contract |
| `npm test` | Chạy 47 test trên một chain tạm trong bộ nhớ |
| `npm run node` | Bật một blockchain local ở `http://127.0.0.1:8545`, chain id 31337 |
| `npm run deploy:local` | Deploy lên node local, ghi `deployments/localhost.json` |
| `npm run mint:local` | Chạy thử cả luồng voucher trên node local: ký, mint từ một tài khoản khác, đọc lại chủ và DNA |
| `npm run deploy:amoy` | Deploy lên testnet Polygon Amoy (mục 12.2) |
| `npm run export-abi` | Ghi lại [chain/abi/BaoFish.json](chain/abi/BaoFish.json). Chạy sau mỗi lần sửa contract |
| `npm run vector` | Sinh lại bộ số mẫu EIP-712 |

Test được chia theo đúng các lời hứa của contract:

| Nhóm test trong [chain/test/BaoFish.ts](chain/test/BaoFish.ts) | Kiểm tra |
| --- | --- |
| deployment | Tên, ký hiệu, role, domain EIP-712, từ chối địa chỉ 0 |
| mintWithVoucher | Mint đúng người và đúng DNA; bên thứ ba gửi hộ được; hết hạn; người ký không có role; role bị thu hồi; sửa từng trường sau khi ký; chữ ký hỏng; dùng lại voucher; sai chain id; sai địa chỉ contract; sai tên hoặc version của domain; ví nhận không hợp lệ |
| token URI | Ghép base URI với id; chỉ admin đổi được |
| role administration | Thêm minter thứ hai, thu hồi minter, chuyển giao admin, người lạ không cấp được role |
| supportsInterface | Báo đúng các chuẩn được hỗ trợ |
| transfers | Chuyển cá giữa các ví; danh sách token và DNA vẫn đúng; người lạ không chuyển được cá của người khác |

[chain/test/VoucherVector.ts](chain/test/VoucherVector.ts) kiểm tra riêng rằng contract tính ra đúng bộ số mẫu ở mục 6.3.

**ABI** (Application Binary Interface) là bản mô tả các hàm, event và lỗi của contract, ở dạng JSON. Code bên ngoài cần nó để biết cách đóng gói một lời gọi hàm thành byte. Dự án có ba nơi mang ABI, và cả ba phải khớp với contract:

| Nơi | Dạng | Ai dùng |
| --- | --- | --- |
| [chain/abi/BaoFish.json](chain/abi/BaoFish.json) | JSON đầy đủ, do `npm run export-abi` sinh ra | Nguồn tham chiếu |
| `BAO_FISH_ABI` trong [client/src/chain/wallet.ts](client/src/chain/wallet.ts) | Vài dòng chữ dễ đọc, chỉ gồm những hàm client gọi | ethers trong trình duyệt |
| Phần gọi contract của server | Tự mã hoá đúng những hàm cần đọc | [server/internal/chain/erc721.go](server/internal/chain/erc721.go) |

Đổi chữ ký của một hàm trong contract mà quên một trong ba nơi là lỗi tích hợp hay gặp nhất.

---

## 10. Bảo mật

### 10.1 Bốn loại khoá trong hệ thống

| Khoá | Nằm ở đâu | Làm được gì | Nếu lộ |
| --- | --- | --- | --- |
| **Deployer** | Máy của bạn, file `chain/.env`, chỉ dùng lúc deploy | Trả gas để deploy contract | Mất số coin trong ví đó. Không ảnh hưởng contract đã deploy, nếu admin là một ví khác |
| **Admin** (`DEFAULT_ADMIN_ROLE`) | Lý tưởng là ví cứng hoặc multisig | Cấp và thu hồi quyền minter, đổi `baseURI` | Kẻ gian tự cấp quyền minter cho mình và trỏ metadata đi nơi khác. Đây là khoá quan trọng nhất |
| **Minter** (`MINTER_ROLE`) | Biến môi trường `MINTER_PRIVATE_KEY` trên server | Ký voucher | Kẻ gian tự ký voucher và mint cá giả. **Không** lấy được cá đã có, **không** lấy được tiền (ví này không cần giữ đồng nào). Khắc phục: admin thu hồi quyền của khoá cũ và cấp cho khoá mới |
| **Ví người chơi** | MetaMask của họ | Mọi thứ với tài sản của họ | Game không can thiệp được. Không ai khôi phục được |

Quy tắc bắt buộc:

- Ba địa chỉ deployer, admin và minter nên là **ba ví khác nhau**. Trên testnet có thể gộp deployer và admin; minter luôn tách riêng.
- Không commit private key. `chain/.env` và `server/.env` đã nằm trong `.gitignore`. Trên server thật, đưa `MINTER_PRIVATE_KEY` vào qua biến môi trường của Jenkins hoặc Docker, không ghi vào file trong repo.
- Các private key in sẵn trong tài liệu Hardhat (và trong `chain/fixtures/`) là **khoá công khai cả thế giới đều biết**. Chỉ dùng trên mạng local. Gửi coin thật vào các địa chỉ đó là mất ngay.
- Xoay khoá minter định kỳ, và ngay lập tức khi nghi ngờ bị lộ:

```
admin gọi: revokeRole(MINTER_ROLE, địaChỉCũ)
admin gọi: grantRole(MINTER_ROLE, địaChỉMới)
đổi MINTER_PRIVATE_KEY trên server rồi khởi động lại
```

### 10.2 Các kiểu tấn công và lá chắn tương ứng

| Tấn công | Lá chắn trong dự án |
| --- | --- |
| Giả mạo địa chỉ ví khi gọi API | Đăng nhập bằng chữ ký, sau đó dùng JWT (Phần 5) |
| Dùng lại chữ ký đăng nhập cũ | Nonce dùng một lần, hết hạn sau 5 phút |
| Dùng lại voucher | Mỗi `tokenId` chỉ mint được một lần |
| Đem voucher sang chain hoặc contract khác | Domain EIP-712 chứa `chainId` và `verifyingContract` |
| Sửa nội dung voucher | Sửa bất kỳ trường nào là chữ ký không còn khớp |
| Chặn giao dịch mint rồi gửi trước (front-running) | Vô hại: token luôn về `voucher.to`. Kẻ gửi trước chỉ trả gas hộ |
| Voucher bị bỏ quên lâu ngày | `deadline`, mặc định 15 phút |
| Bán cá lấy ngọc trai rồi vẫn mint | Cá `pending` và `minted` không lên được chợ ngọc trai (mục 4.4) |
| Client báo láo "tôi mint rồi" | Server tự đọc receipt và `ownerOf` từ chain |
| Trang giả mạo dụ người chơi ký | Thông điệp đăng nhập ghi rõ tên ứng dụng, URI, và câu "không tốn gas, không gửi giao dịch". Game không bao giờ hỏi seed phrase |
| Chữ ký "dị dạng" (malleability) | Thư viện `ECDSA` của OpenZeppelin từ chối chữ ký không chuẩn |

### 10.3 Những rủi ro còn lại, nói thẳng

- **Server là điểm tin cậy cho metadata.** Ảnh và chỉ số đến từ API của ta. Server sập thì NFT vẫn tồn tại nhưng ví không hiện được ảnh. Hướng giải: IPFS (Phần 14).
- **RPC là điểm tin cậy cho việc đọc.** Server tin câu trả lời của nhà cung cấp RPC. Dùng nhà cung cấp uy tín.
- **Reorg.** Blockchain đôi khi "viết lại" vài block mới nhất. Một giao dịch vừa thành công vẫn có xác suất nhỏ biến mất. Server đọc ở block mới nhất, và lần đồng bộ sau sẽ tự sửa. Với tài sản giá trị cao, nên chờ thêm xác nhận.
- **JWT trong `localStorage`.** Một lỗi XSS trên trang có thể đánh cắp token. Token chỉ cho phép hành động trong game, không cho phép chuyển NFT (việc đó cần chữ ký của ví).
- **Contract không sửa được.** Lỗi trong contract đã deploy là vĩnh viễn. Trước mainnet cần review độc lập hoặc audit.
- **Mọi thứ on-chain là công khai.** Ai cũng thấy ví nào giữ con cá nào.

### 10.4 Điều không bao giờ được làm

- Không yêu cầu, không lưu, không log private key hay seed phrase của người chơi.
- Không dùng khoá test của Hardhat trên testnet công khai hay mainnet.
- Không để ví minter giữ coin.
- Không bật `FRONTEND_URL=*` (CORS mở) trên production.

---

## 11. Cấu hình và môi trường

### 11.1 Server ([server/.env.example](server/.env.example), [docker-compose.yml](docker-compose.yml))

| Biến | Mặc định | Ý nghĩa |
| --- | --- | --- |
| `JWT_SECRET` | `change-me-in-production` | Khoá ký JWT. **Bắt buộc đổi** trên production: chuỗi ngẫu nhiên dài |
| `JWT_EXPIRATION` | `24h` | Thời hạn phiên đăng nhập bằng ví |
| `FRONTEND_URL` | `http://localhost:4000` | Origin được phép gọi API (CORS); cũng là dòng `URI` trong thông điệp đăng nhập |
| `PUBLIC_API_URL` | `http://localhost:4001/api/v1` | Địa chỉ công khai của API, dùng để dựng link ảnh trong metadata |
| `CHAIN_ID` | `80002` | Mạng mà game dùng |
| `CHAIN_NAME` | `Polygon Amoy` | Tên hiển thị, và tên khi thêm mạng vào ví |
| `CHAIN_CURRENCY` | `POL` | Ký hiệu coin trả gas |
| `CHAIN_EXPLORER_URL` | `https://amoy.polygonscan.com` | Để dựng link tới giao dịch và token. Đặt rỗng (`CHAIN_EXPLORER_URL=`) nghĩa là không có explorer, dùng cho chain local |
| `CHAIN_PUBLIC_RPC` | `https://polygon-amoy.drpc.org` | RPC công khai gửi cho **ví của người chơi** khi thêm mạng |
| `BLOCKCHAIN_RPC` | rỗng | RPC mà **server** dùng để đọc chain. Có thể là URL kèm API key riêng |
| `CONTRACT_ADDRESS` | rỗng | Địa chỉ contract `BaoFish` đã deploy |
| `MINTER_PRIVATE_KEY` | rỗng | Khoá ký voucher. Địa chỉ của nó phải có `MINTER_ROLE` trên contract |
| `MINT_VOUCHER_TTL` | `15m` | Voucher có hiệu lực bao lâu. Ngắn thì an toàn hơn; quá ngắn thì giao dịch chậm sẽ bị `VoucherExpired` |

Minting chỉ bật khi **cả ba** biến `BLOCKCHAIN_RPC`, `CONTRACT_ADDRESS` và `MINTER_PRIVATE_KEY` có giá trị dùng được. Nếu khoá hoặc địa chỉ sai định dạng, server ghi lỗi vào log (không in khoá ra) và chạy với minting tắt. Lúc khởi động server còn kiểm tra ở chế độ nền rằng RPC trả đúng chain id và ví minter có `MINTER_ROLE`; nếu sai nó chỉ cảnh báo trong log, không dừng server. Kiểm tra nhanh:

```bash
curl http://localhost:4001/api/v1/chain/config
# {"success":true,"data":{"enabled":true,"chain_id":80002,"chain_name":"Polygon Amoy",...}}
```

Vì sao có hai biến RPC: `BLOCKCHAIN_RPC` thường chứa API key trả tiền nên chỉ server được biết; `CHAIN_PUBLIC_RPC` được gửi xuống trình duyệt nên phải là endpoint công khai.

### 11.2 Workspace contract ([chain/.env.example](chain/.env.example))

| Biến | Dùng khi | Ý nghĩa |
| --- | --- | --- |
| `AMOY_RPC_URL` | Deploy lên Amoy | RPC của testnet |
| `DEPLOYER_PRIVATE_KEY` | Deploy lên Amoy | Ví trả gas deploy |
| `ADMIN_ADDRESS` | Deploy | Ví nhận quyền admin. Mặc định là deployer |
| `MINTER_ADDRESS` | Deploy | **Địa chỉ** (không phải private key) của ví minter mà server giữ |
| `BASE_TOKEN_URI` | Deploy | Ví dụ `https://fish.b4f.site/api/v1/metadata/fish/`. Phải kết thúc bằng `/` |

### 11.3 Client

Client chỉ cần `VITE_API_URL`. Mọi thông tin về chain (chain id, tên mạng, địa chỉ contract, explorer) client lấy từ `GET /chain/config` lúc khởi động, nên đổi mạng hay đổi contract **không cần build lại frontend**.

---

## 12. Thực hành từng bước

### 12.1 Chạy toàn bộ trên máy (không tốn đồng nào)

Cần bốn terminal. Mọi thứ chạy trên mạng Hardhat local, coin là giả.

**Terminal 1: blockchain local**

```bash
cd chain
npm install
npm run node
```

Lệnh này dựng một blockchain trên máy tại `http://127.0.0.1:8545` (chain id 31337) và in ra 20 tài khoản test, mỗi tài khoản có 10.000 ETH giả. Để nguyên terminal này chạy.

**Terminal 2: deploy contract**

```bash
cd chain
npm run deploy:local
```

Script in ra địa chỉ contract và ghi vào `chain/deployments/localhost.json`. Trên một node vừa khởi động, địa chỉ luôn là `0x5FbDB2315678afecb367f032d93F642f64180aa3` (địa chỉ contract được tính từ địa chỉ người deploy và số thứ tự giao dịch của họ, nên lặp lại được). Admin là tài khoản #0, minter là tài khoản #1.

**Terminal 3: server**

Trong `server/.env`:

```ini
CHAIN_ID=31337
CHAIN_NAME=Hardhat Local
CHAIN_CURRENCY=ETH
CHAIN_EXPLORER_URL=
CHAIN_PUBLIC_RPC=http://127.0.0.1:8545
BLOCKCHAIN_RPC=http://127.0.0.1:8545
CONTRACT_ADDRESS=0x5FbDB2315678afecb367f032d93F642f64180aa3
# Khoá của tài khoản Hardhat #1. Công khai, chỉ dùng trên máy.
MINTER_PRIVATE_KEY=0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d
```

```bash
docker compose up -d postgres
cd server
go run ./cmd/server
```

**Terminal 4: client**

```bash
cd client
npm install
npm run dev
```

Client chạy ở `http://localhost:4000` (cổng được cố định trong `client/vite.config.ts`).

**Trong trình duyệt**

1. Cài MetaMask. Tạo một ví mới chỉ để thử nghiệm, đừng dùng ví có tài sản thật.
2. Import một tài khoản test: MetaMask → Add account → Import account → dán private key của tài khoản #2 mà Terminal 1 đã in ra.
3. Mở `http://localhost:4000`, bấm **Connect wallet**. MetaMask hỏi cho phép kết nối, rồi hỏi ký thông điệp đăng nhập. Đọc nội dung thông điệp và đối chiếu với mục 5.2.
4. Vào trang **Wallet**, bấm **Mint** cạnh một con cá. Lần đầu, MetaMask hỏi thêm mạng "Hardhat Local" và chuyển sang mạng đó. Sau đó nó hiện giao dịch `mintWithVoucher` kèm phí gas ước tính. Bấm Confirm.
5. Con cá chuyển sang trạng thái **On-chain**.

**Tự kiểm chứng bằng tay**, không qua game:

```bash
cd chain
npx hardhat console --network localhost
```

Console mở ra một dấu nhắc `>`. Gõ từng dòng, đợi dòng trước chạy xong rồi mới gõ dòng sau:

```js
const { ethers } = await network.create();   // kết nối tới node local (Hardhat 3 không tự tạo sẵn biến ethers)
const fish = await ethers.getContractAt("BaoFish", "0x5FbDB2315678afecb367f032d93F642f64180aa3");
await fish.ownerOf(1);        // địa chỉ ví đang giữ token số 1
await fish.genesOf(1);        // DNA dưới dạng số nguyên lớn, có chữ n ở cuối
await fish.tokenURI(1);       // 'http://localhost:4001/api/v1/metadata/fish/1'
```

Thay số `1` bằng id con cá bạn vừa mint (id hiện trên trang Wallet). Gõ `.exit` để thoát. Mở URL của `tokenURI` trong trình duyệt để xem JSON metadata.

Chưa muốn đụng tới game? `npm run mint:local` trong `chain/` chạy trọn luồng voucher chỉ với contract: tài khoản #1 ký voucher, tài khoản #2 gửi giao dịch, rồi script đọc lại chủ sở hữu và DNA từ chain.

Muốn máy tự chạy trọn cả luồng qua API thật (đăng nhập bằng ví, mint, xác nhận, metadata, chuyển token, đồng bộ)? Dùng `npm run e2e:local` trong `chain/`. Script cần một API riêng với database trống và một contract mới; chạy lần đầu khi chưa có API đó, nó deploy contract và in ra đúng các biến môi trường cần dùng. Chi tiết nằm ở đầu file [chain/scripts/e2e-local.ts](chain/scripts/e2e-local.ts).

**Thử luồng đồng bộ**: trong MetaMask, gửi (Send) NFT đó sang tài khoản test #3. Quay lại game, vào Wallet, bấm **Check on-chain ownership**. Con cá rời bể của bạn.

Lỗi hay gặp khi chạy local:

| Triệu chứng | Nguyên nhân | Cách sửa |
| --- | --- | --- |
| MetaMask báo nonce sai, hoặc giao dịch treo mãi | Bạn đã khởi động lại `npm run node`. Chain mới bắt đầu từ 0, còn MetaMask nhớ lịch sử cũ | MetaMask → Settings → Advanced → Clear activity tab data |
| `chain/config` trả `enabled: false` | Thiếu một trong ba biến RPC, địa chỉ contract, khoá minter | Xem mục 11.1 |
| Mint bị từ chối với `InvalidSigner` | Khoá minter trên server không khớp địa chỉ được cấp `MINTER_ROLE` lúc deploy | Dùng đúng khoá của tài khoản #1, hoặc deploy lại |
| Server chạy trong Docker không gọi được RPC | Trong container, `127.0.0.1` là chính container | Dùng `http://host.docker.internal:8545` |
| Khởi động lại node thì contract biến mất | Node Hardhat lưu mọi thứ trong RAM | Chạy lại `npm run deploy:local` |
| Game báo "This fish is already minted" với một con cá chưa từng mint | `npm run mint:local` đã mint token mang đúng id đó (script lấy id còn trống đầu tiên, thường là 1), còn database của game không biết token này | Mint một con cá khác, hoặc khởi động lại node rồi deploy lại. Khi bấm đồng bộ, server bỏ qua token lạ và hiện một cảnh báo (mục 7.3) |

### 12.2 Deploy lên Polygon Amoy (testnet công khai)

1. **Tạo ví.** Trong MetaMask tạo hai tài khoản mới: một làm deployer kiêm admin, một làm minter. Ghi lại địa chỉ của cả hai và private key của từng ví (MetaMask → Account details → Show private key).
2. **Xin coin test.** Vào faucet mà tài liệu Polygon dẫn tới, `https://faucet.polygon.technology/`, chọn mạng Amoy và coin POL, rồi xin POL test cho ví deployer. Deploy cần khoảng 2 triệu gas nên một lần xin là đủ. Ví minter không cần coin. Ví người chơi dùng để thử mint thì cần một ít. Faucet có thể yêu cầu đăng nhập hoặc giới hạn số lần xin mỗi ngày; điều kiện cụ thể xem ngay trên trang đó.
3. **Lấy RPC.** Trang "RPC endpoints" trong tài liệu Polygon liệt kê `https://polygon-amoy.drpc.org` cho Amoy (chain id 80002, coin POL, explorer `https://amoy.polygonscan.com`). RPC công khai miễn phí nhưng có giới hạn tốc độ và đôi khi đổi địa chỉ. Khi chạy thật, đăng ký một nhà cung cấp (Alchemy, Infura, QuickNode...) để có URL riêng ổn định hơn. Nếu một RPC không trả lời, tìm "Amoy" hoặc chain id `80002` trên chainlist.org để có danh sách thay thế.
4. **Cấu hình `chain/.env`:**

```ini
AMOY_RPC_URL=https://polygon-amoy.drpc.org
DEPLOYER_PRIVATE_KEY=0x...khoá ví deployer...
MINTER_ADDRESS=0x...địa chỉ ví minter...
BASE_TOKEN_URI=https://fish.b4f.site/api/v1/metadata/fish/
```

5. **Deploy:**

```bash
cd chain
npm run deploy:amoy
```

Ghi lại địa chỉ contract (cũng được lưu trong `chain/deployments/amoy.json`). Mở `https://amoy.polygonscan.com/address/<địa chỉ>` để thấy contract của bạn trên explorer.

6. **Cấu hình server production.** Trong file `.env` cạnh `docker-compose.yml` trên máy chủ (file này không nằm trong git):

```ini
JWT_SECRET=<chuỗi ngẫu nhiên dài>
FRONTEND_URL=https://fish.b4f.site
PUBLIC_API_URL=https://fish.b4f.site/api/v1
VITE_API_URL=https://fish.b4f.site/api/v1
CHAIN_ID=80002
BLOCKCHAIN_RPC=<URL RPC của server>
CONTRACT_ADDRESS=<địa chỉ vừa deploy>
MINTER_PRIVATE_KEY=<private key ví minter>
```

7. **Deploy lại** qua Jenkins như bình thường, rồi kiểm tra `https://fish.b4f.site/api/v1/chain/config` trả `"enabled": true`.
8. **Thử mint** bằng một ví người chơi có POL test.

### 12.3 Trước khi lên mainnet

- [ ] Contract được người thứ hai review, lý tưởng là audit.
- [ ] Admin là multisig (ví dụ Safe), không phải một private key đơn lẻ.
- [ ] Minter là khoá riêng, không giữ coin, có quy trình xoay khoá.
- [ ] `JWT_SECRET` mạnh; `FRONTEND_URL` đúng domain; HTTPS mọi nơi.
- [ ] RPC trả phí, có dự phòng.
- [ ] `BASE_TOKEN_URI` trỏ tới domain production và metadata truy cập được từ internet.
- [ ] Xác minh mã nguồn contract trên Polygonscan để ai cũng đọc được code.
- [ ] Đã chạy trọn vẹn trên Amoy: đăng nhập, mint, chuyển, đồng bộ.
- [ ] Trang Wallet nói rõ với người chơi cái gì on-chain, cái gì không, và phí do ai trả.
- [ ] Đã tìm hiểu quy định pháp lý và thuế nơi bạn hoạt động, nếu NFT có giá trị tiền thật.

---

## 13. Chi phí

| Việc | Ai trả | Bao nhiêu |
| --- | --- | --- |
| Đăng nhập bằng ví | Không ai | Miễn phí, chỉ là chữ ký |
| Server ký voucher | Không ai | Miễn phí |
| Giao dịch mint | Người chơi | Khoảng 174.000 đến 180.000 gas (hai lần đo trên node local: 174.198 và 174.234 gas; con số xê dịch nhẹ theo nội dung DNA) |
| Chuyển NFT | Người chuyển | Rẻ hơn mint |
| Server đọc chain | Không ai (trong hạn mức RPC) | Miễn phí với RPC công cộng; gói trả phí khi lưu lượng lớn |
| Deploy contract | Bạn, một lần | Khoảng 2,03 triệu gas (đo trên node local: 2.027.845 gas) |

Công thức: `phí = gas × giá gas`, với 1 gwei = 0,000000001 POL. Ví dụ ở mức giá 30 gwei:

| Việc | Gas | Phí ở 30 gwei |
| --- | --- | --- |
| Mint một con cá | 174.198 | 174.198 × 30 gwei ≈ 0,0052 POL |
| Deploy contract | 2.027.845 | 2.027.845 × 30 gwei ≈ 0,061 POL |

30 gwei chỉ là con số để minh hoạ phép nhân. Giá gas thật thay đổi theo từng thời điểm; MetaMask luôn hiện ước tính trước khi người chơi xác nhận. Lượng gas thì gần như cố định vì nó phụ thuộc vào code của contract, không phụ thuộc mạng nào.

Vì sao mint tốn nhiều gas hơn một lần chuyển NFT: mint phải ghi mới nhiều ô lưu trữ cùng lúc (chủ sở hữu, số dư, `genesOf`, và các danh sách của `ERC721Enumerable`). Ghi một ô mới là thao tác đắt nhất trên EVM.

Trên testnet và local mọi thứ đều miễn phí vì coin là giả.

---

## 14. Lộ trình mở rộng

Những gì **đã có** trong code: đăng nhập bằng chữ ký, contract ERC-721 có voucher, mint do người chơi trả gas, xác minh on-chain, đồng bộ quyền sở hữu, metadata động.

Những gì **chưa có**, xếp theo thứ tự nên làm:

| # | Việc | Vì sao | Độ khó |
| --- | --- | --- | --- |
| 1 | Xác minh mã nguồn trên Polygonscan | Minh bạch; explorer hiện được tên hàm | Thấp |
| 2 | Trang công khai cho từng con cá | `external_url` trong metadata trỏ tới `/fish/<id>`, nhưng hôm nay trang đó chỉ chủ của con cá xem được. Người xem NFT từ marketplace cần một trang không đòi đăng nhập | Thấp |
| 3 | Phát event cập nhật metadata (ERC-4906) | Marketplace tự làm mới khi cá lên level | Thấp, nhưng phải deploy contract mới |
| 4 | Tiền bản quyền (ERC-2981) | Nhận phần trăm khi NFT được bán lại | Thấp, deploy mới |
| 5 | Mint không tốn gas cho người chơi (relayer) | Người mới không cần có POL. Contract **đã cho phép** người thứ ba gửi voucher, chỉ cần thêm một dịch vụ gửi hộ | Trung bình |
| 6 | Indexer nghe event `Transfer` | Đồng bộ tức thời thay vì phải bấm nút | Trung bình |
| 7 | Ảnh trên IPFS | NFT không còn phụ thuộc server của ta | Trung bình |
| 8 | Chợ on-chain (mua bán bằng POL ngay trong game) | Giao dịch NFT trong game | Cao: thêm contract, cần audit |
| 9 | Ngọc trai thành token ERC-20 | Kinh tế on-chain | Cao, kèm rủi ro pháp lý. Cân nhắc kỹ |
| 10 | Lai tạo on-chain (ghi cha mẹ vào contract) | Phả hệ kiểm chứng được | Cao |
| 11 | Contract nâng cấp được (proxy) | Sửa được lỗi sau deploy | Cao, thêm bề mặt tấn công |

---

## 15. Câu hỏi thường gặp

**Tôi có cần coin thật để thử không?**
Không. Mạng local và testnet dùng coin giả.

**Người chơi không có ví thì sao?**
Chơi như khách, đầy đủ tính năng trừ mint. Sau này kết nối ví thì tiến trình được giữ nguyên.

**Người chơi mất seed phrase thì sao?**
Họ mất quyền với ví và mọi NFT trong đó. Game không khôi phục được và cũng không nên có khả năng đó.

**Game sập thì NFT còn không?**
Token và DNA còn nguyên trên blockchain, chủ sở hữu vẫn chuyển và bán được. Ảnh và chỉ số do server phục vụ nên sẽ không hiển thị cho tới khi metadata được đưa lên nơi lưu trữ bền vững (IPFS).

**Server có lấy lại được con cá đã mint không?**
Không. Contract không có hàm nào cho phép admin hay minter chuyển token của người khác. Bạn có thể tự kiểm tra trong `BaoFish.sol`.

**Vì sao `tokenId` bằng id trong database?**
Để ánh xạ giữa chain và database không cần bảng trung gian, và để cùng một con cá không thể mint hai lần.

**Sửa contract sau khi deploy được không?**
Không. Phải deploy contract mới ở địa chỉ mới rồi trỏ server sang. Token ở contract cũ vẫn tồn tại ở đó.

**Vì sao ngọc trai không nằm trên chain?**
Ngọc trai được cộng trừ liên tục (nhiệm vụ, mua thức ăn). Đưa lên chain thì mỗi lần cho cá ăn thành một giao dịch tốn phí. Ngoài ra, token có giá trị tiền thật kéo theo nghĩa vụ pháp lý.

**Một ví dùng trên hai thiết bị?**
Cùng một tài khoản game. Mỗi thiết bị đăng nhập riêng và có JWT riêng.

**Người khác thấy được gì về tôi trên chain?**
Địa chỉ ví của bạn, những con cá bạn đã mint, DNA của chúng, và mọi lần chuyển. Không thấy tên, level hay bể cá, trừ khi họ gọi API metadata công khai của token.

**Testnet và mainnet khác nhau gì khi deploy?**
Cùng code, cùng lệnh. Chỉ khác RPC, chain id, và coin là thật. Xem checklist ở mục 12.3.

---

## 16. Thuật ngữ

| Thuật ngữ | Nghĩa |
| --- | --- |
| ABI | Bản mô tả hàm và event của contract, để client biết cách gọi |
| Address | Địa chỉ tài khoản hoặc contract: `0x` + 40 ký tự hex |
| Block | Một lô giao dịch được ghi cùng lúc vào blockchain |
| Chain id | Số định danh một mạng: 137 Polygon, 80002 Amoy, 31337 Hardhat |
| Deploy | Đưa bytecode của contract lên blockchain |
| Digest | Giá trị băm 32 byte thực sự được ký |
| `ecrecover` | Phép tính ra địa chỉ người ký từ dữ liệu và chữ ký |
| EIP / ERC | Đề xuất và chuẩn của Ethereum. ERC-20 token thường, ERC-721 NFT |
| EIP-191 | Chuẩn ký văn bản (`personal_sign`) |
| EIP-712 | Chuẩn ký dữ liệu có cấu trúc kèm domain |
| EIP-1193 | Giao diện `window.ethereum` giữa trang web và ví |
| EIP-4361 | "Sign-In with Ethereum": mẫu thông điệp đăng nhập |
| Event / log | Bản ghi contract phát ra, ứng dụng ngoài đọc được |
| EVM | Máy ảo chạy smart contract |
| Explorer | Trang web tra cứu blockchain (Polygonscan) |
| Faucet | Trang phát coin testnet miễn phí |
| Gas | Đơn vị đo chi phí tính toán của giao dịch |
| Hardhat | Bộ công cụ phát triển contract: biên dịch, test, node local, deploy |
| JSON-RPC | Giao thức để ứng dụng nói chuyện với node |
| JWT | Token phiên đăng nhập do server ký (web thông thường, không phải blockchain) |
| keccak256 | Hàm băm của Ethereum |
| Lazy mint | Mint theo kiểu "ký trước, người nhận tự gửi giao dịch sau" |
| Mainnet / testnet | Mạng thật / mạng thử nghiệm |
| Metadata | JSON mô tả một NFT: tên, ảnh, thuộc tính |
| Mint | Tạo một token mới |
| Minter | Ví của server có quyền ký voucher |
| Nonce | Số dùng một lần để chống replay |
| Off-chain / on-chain | Ngoài / trên blockchain |
| OpenZeppelin | Thư viện contract chuẩn, đã được audit |
| Private key | Khoá bí mật 32 byte kiểm soát một tài khoản |
| Receipt | Kết quả của một giao dịch đã vào block: thành công hay không, event, gas đã dùng |
| Reorg | Blockchain thay thế vài block mới nhất bằng nhánh khác |
| Replay | Dùng lại một chữ ký hợp lệ cũ |
| RPC | Điểm truy cập HTTP tới một node |
| Seed phrase | 12 đến 24 từ dùng để khôi phục ví |
| Smart contract | Chương trình lưu và chạy trên blockchain |
| Solidity | Ngôn ngữ viết smart contract cho EVM |
| `tokenId` | Số định danh một NFT trong contract |
| `tokenURI` | Hàm trả về URL metadata của một token |
| Transaction | Thao tác ghi lên blockchain, có chữ ký và tốn gas |
| Voucher | Phiếu cho phép mint do server ký |
| Wallet | Phần mềm giữ private key và ký thay người dùng (MetaMask) |

---

## 17. Bản đồ code

Phần này là mục lục ngược: từ khái niệm tìm ra file. Mọi đường dẫn tính từ gốc repo.

### 17.1 Nên đọc theo thứ tự nào

Nếu chỉ có một giờ, đọc sáu file sau theo đúng thứ tự. Mỗi file dựa trên file trước nó.

1. [chain/contracts/BaoFish.sol](chain/contracts/BaoFish.sol): toàn bộ luật on-chain trong 160 dòng. Phần 9 giải thích từng khối.
2. [chain/test/BaoFish.ts](chain/test/BaoFish.ts): mỗi luật của contract có một test. Chỉ cần đọc tên các test là biết contract cam kết điều gì.
3. [server/internal/chain/voucher.go](server/internal/chain/voucher.go): server băm và ký voucher (mục 6.3).
4. [server/internal/service/mint_service.go](server/internal/service/mint_service.go): điều kiện cấp voucher và ba phép kiểm tra khi xác nhận (mục 6.5).
5. [client/src/chain/wallet.ts](client/src/chain/wallet.ts): mọi lời gọi tới ví của người chơi nằm trong một file này.
6. [client/src/pages/wallet/mintFlow.ts](client/src/pages/wallet/mintFlow.ts): ba bước mint nhìn từ phía người chơi.

### 17.2 `chain/`: contract và công cụ (Solidity, Hardhat, TypeScript)

| File | Vai trò | Đọc thêm |
| --- | --- | --- |
| [chain/contracts/BaoFish.sol](chain/contracts/BaoFish.sol) | Contract ERC-721 duy nhất của dự án | Phần 9 |
| [chain/test/BaoFish.ts](chain/test/BaoFish.ts) | Test hành vi: mint bằng voucher, phân quyền, chuyển nhượng, `tokenURI` | Mục 9.9 |
| [chain/test/VoucherVector.ts](chain/test/VoucherVector.ts) | Kiểm tra contract tính ra đúng các con số trong bộ số mẫu | Mục 6.3 |
| [chain/fixtures/voucher-vector.json](chain/fixtures/voucher-vector.json) | Bộ số mẫu EIP-712 dùng chung cho contract và server | Mục 6.3 |
| [chain/lib/voucher.ts](chain/lib/voucher.ts) | Bản TypeScript của phép ký voucher (`signMintVoucher()`), dùng trong test và script | Mục 6.2 |
| [chain/scripts/deploy.ts](chain/scripts/deploy.ts) | Deploy contract, cấp role, ghi địa chỉ vào `chain/deployments/` | Mục 12.1, 12.2 |
| [chain/scripts/mint-local.ts](chain/scripts/mint-local.ts) | Mint thử một token trên mạng local, không cần server | Mục 12.1 |
| [chain/scripts/e2e-local.ts](chain/scripts/e2e-local.ts) | Chạy trọn luồng qua API thật trên node local: đăng nhập, mint, xác nhận, metadata, chuyển token, đồng bộ | Mục 12.1 |
| [chain/scripts/export-abi.ts](chain/scripts/export-abi.ts) | Xuất ABI ra [chain/abi/BaoFish.json](chain/abi/BaoFish.json) | Mục 9.9 |
| [chain/scripts/voucher-vector.ts](chain/scripts/voucher-vector.ts) | Sinh lại bộ số mẫu khi đổi cấu trúc voucher | Mục 6.3 |
| [chain/hardhat.config.ts](chain/hardhat.config.ts) | Phiên bản Solidity và danh sách mạng (`localhost`, `amoy`) | Mục 11.2 |

### 17.3 `server/`: API (Go)

Đăng nhập bằng ví:

| File | Vai trò |
| --- | --- |
| [server/internal/auth/wallet.go](server/internal/auth/wallet.go) | Nonce, thông điệp đăng nhập, kiểm tra chữ ký `personal_sign` |
| [server/internal/auth/token.go](server/internal/auth/token.go) | Ký và đọc JWT |
| [server/internal/service/auth_service.go](server/internal/service/auth_service.go) | Luồng đăng nhập, nâng cấp khách thành tài khoản ví, `ChainConfig()` cho `GET /chain/config` |
| [server/internal/middleware/auth.go](server/internal/middleware/auth.go) | Đọc JWT; `RequireWalletKeeper()` chặn khách ở các endpoint chain |

Gói [server/internal/chain/](server/internal/chain/) chứa mọi thứ biết về blockchain. Nó không đụng tới database và không biết luật chơi, nên test được một mình:

| File | Vai trò | Đọc thêm |
| --- | --- | --- |
| [server/internal/chain/voucher.go](server/internal/chain/voucher.go) | Băm EIP-712 và ký voucher. `Signer` giữ khoá minter và không bao giờ in nó ra | Mục 6.2, 6.3 |
| [server/internal/chain/rpc.go](server/internal/chain/rpc.go) | Client JSON-RPC tối giản: giới hạn thời gian và kích thước phản hồi | Mục 2.6 |
| [server/internal/chain/erc721.go](server/internal/chain/erc721.go) | Các lời gọi chỉ đọc tới contract (`ownerOf`, `balanceOf`, `tokenOfOwnerByIndex`, `genesOf`), đọc receipt và log `FishMinted` | Mục 6.5, 7.3 |
| [server/internal/chain/metadata.go](server/internal/chain/metadata.go) | Dựng JSON metadata của token | Phần 8 |
| [server/internal/chain/svg.go](server/internal/chain/svg.go), [shapes.go](server/internal/chain/shapes.go), [art.go](server/internal/chain/art.go) | Vẽ ảnh SVG của cá từ cùng bộ hình dạng và nét vẽ với client | Phần 8 |
| [server/internal/chain/chain.go](server/internal/chain/chain.go) | Kiểm tra và chuẩn hoá địa chỉ, hash giao dịch, DNA | |
| [server/internal/chain/testdata/](server/internal/chain/testdata/) | Bản sao bộ số mẫu của contract và ảnh mẫu để so; `golden.cjs` tạo ảnh mẫu từ chính code vẽ cá của client | Mục 6.3 |

Phần nối gói đó vào trò chơi:

| File | Vai trò | Đọc thêm |
| --- | --- | --- |
| [server/internal/service/mint_service.go](server/internal/service/mint_service.go) | `MintVoucher()`: điều kiện cấp voucher. `ConfirmMint()`, `verifyMint()`: ba phép kiểm tra trước khi công nhận một lần mint | Mục 6.5 |
| [server/internal/service/chain_sync.go](server/internal/service/chain_sync.go) | `SyncChain()`: đối chiếu bể cá với ví; chuyển cá giữa hai người chơi hoặc vào nhà giữ hộ | Phần 7 |
| [server/internal/service/metadata_service.go](server/internal/service/metadata_service.go) | `TokenMetadata()`, `TokenImage()`: lấy con cá từ database rồi nhờ gói chain dựng JSON và ảnh | Phần 8 |
| [server/internal/service/chain.go](server/internal/service/chain.go) | Hai interface `VoucherSigner` và `ChainReader` (nhờ đó test thay được blockchain bằng bản giả), các giới hạn thời gian, tài khoản nhà giữ hộ, `CheckChainSetup()` | Mục 7.3, 11.1 |
| [server/internal/handler/chain_handler.go](server/internal/handler/chain_handler.go) | Năm handler HTTP của phần chain | Mục 6.5, Phần 7, 8 |
| [server/internal/routes/routes.go](server/internal/routes/routes.go) | `registerChainRoutes()`: gắn đường dẫn và middleware | |
| [server/cmd/server/main.go](server/cmd/server/main.go) | `connectChain()` tạo signer và reader lúc khởi động; `checkChain()` kiểm tra RPC và role ở chế độ nền | Mục 11.1 |
| [server/internal/chain/chaintest/chaintest.go](server/internal/chain/chaintest/chaintest.go) | Contract giả chạy trong bộ nhớ, dùng cho test của service và route | |
| [server/internal/service/achievements.go](server/internal/service/achievements.go) | `RecordMint()`: thành tựu lần mint đầu tiên | |
| [server/internal/service/market_service.go](server/internal/service/market_service.go) | Từ chối rao bán cá `pending` hoặc `minted` (`FISH_ON_CHAIN`) | Mục 4.4 |
| [server/internal/model/fish.go](server/internal/model/fish.go) | Các cột on-chain của con cá: trạng thái, token id, contract, chain id, hash giao dịch mint, hạn voucher | Mục 4.4 |
| [server/internal/apperror/errors.go](server/internal/apperror/errors.go) | Bảng mã lỗi và HTTP status | Mục 6.5 |
| [server/config/config.go](server/config/config.go) | Đọc biến môi trường; `ChainSetting` | Mục 11.1 |

### 17.4 `client/`: giao diện (React, TypeScript)

| File | Vai trò | Đọc thêm |
| --- | --- | --- |
| [client/src/chain/wallet.ts](client/src/chain/wallet.ts) | Nơi duy nhất nói chuyện với ví: kết nối, ký thông điệp, đổi mạng, gọi `mintWithVoucher`, đổi lỗi của ví thành câu dễ hiểu. Thư viện `ethers` chỉ được tải khi người chơi dùng tới ví | Phần 5, 6 |
| [client/src/state/store.ts](client/src/state/store.ts) | `signInWithWallet()`; đọc `GET /chain/config` lúc khởi động | Mục 5.2 |
| [client/src/api/client.ts](client/src/api/client.ts), [types.ts](client/src/api/types.ts) | Các lời gọi API và kiểu dữ liệu: `requestMintVoucher()`, `confirmMint()`, `syncChain()`, `FishChain`, `ChainConfig` | Mục 6.5 |
| [client/src/pages/wallet/WalletPage.tsx](client/src/pages/wallet/WalletPage.tsx) | Trang Wallet: kết nối, danh sách cá on-chain, nút đồng bộ | |
| [client/src/pages/wallet/ConnectionPanel.tsx](client/src/pages/wallet/ConnectionPanel.tsx) | Trạng thái ví và mạng, nút đổi mạng | Mục 2.7 |
| [client/src/pages/wallet/MintDialog.tsx](client/src/pages/wallet/MintDialog.tsx) | Hộp thoại mint ba bước | Mục 6.4 |
| [client/src/pages/wallet/mintFlow.ts](client/src/pages/wallet/mintFlow.ts) | Máy trạng thái của ba bước, chạy tiếp được khi hộp thoại đã đóng; tự thử lại khi server báo `TX_NOT_CONFIRMED` | Mục 6.4, 6.6 |
| [client/src/pages/wallet/pendingMints.ts](client/src/pages/wallet/pendingMints.ts) | Nhớ hash giao dịch đã gửi (trong `localStorage`) để xác nhận lại sau khi tải lại trang | Mục 6.6 |
| [client/src/pages/wallet/useWalletNetwork.ts](client/src/pages/wallet/useWalletNetwork.ts) | Theo dõi tài khoản và mạng đang chọn trong ví | |
| [client/src/pages/wallet/HowItWorks.tsx](client/src/pages/wallet/HowItWorks.tsx) | Đoạn giải thích ngắn cho người chơi | |
| [client/src/pages/fish/OwnershipPanel.tsx](client/src/pages/fish/OwnershipPanel.tsx) | Trạng thái on-chain trong hồ sơ từng con cá, link tới explorer | Mục 4.4 |
| [client/src/pages/market/marketRules.ts](client/src/pages/market/marketRules.ts) | Lý do một con cá không rao bán được, trong đó có "đã on-chain" | Mục 4.4 |
| [client/src/fish/shapes.ts](client/src/fish/shapes.ts), [fishArt.ts](client/src/fish/fishArt.ts) | Bộ hình dạng cá và các nét vẽ trên thân cá. Server có bản Go tương ứng để vẽ ảnh NFT | Phần 8 |

### 17.5 Một lần mint đi qua những file nào

| Bước | Client | Server | Contract |
| --- | --- | --- | --- |
| Người chơi bấm Mint | `MintDialog.tsx` gọi `start()` trong `mintFlow.ts` | | |
| 1. Xin voucher | `requestMintVoucher()` trong `api/client.ts` | `MintVoucher()` trong `service/mint_service.go`, ký bằng `chain/voucher.go` | |
| 2. Gửi giao dịch | `ensureChain()` rồi `mintFish()` trong `chain/wallet.ts` | | `mintWithVoucher()` kiểm tra hạn, chữ ký và role, rồi mint |
| 3. Xác nhận | `confirmMint()` trong `api/client.ts` | `ConfirmMint()` trong `service/mint_service.go`, đọc chain qua `chain/erc721.go` | Server đọc receipt và `ownerOf()` |
| Về sau: đồng bộ | `syncChain()` từ `WalletPage.tsx` | `SyncChain()` trong `service/chain_sync.go` | Server đọc `balanceOf()`, `tokenOfOwnerByIndex()`, `ownerOf()`, `genesOf()` |
| Ví hoặc marketplace hiển thị NFT | | `TokenMetadata()`, `TokenImage()` trong `service/metadata_service.go` | `tokenURI()` trả về URL của server |

### 17.6 Lệnh kiểm tra từng phần

```bash
# Contract: biên dịch và chạy toàn bộ test
cd chain && npm test

# Server: toàn bộ test, trong đó gói chain đối chiếu với bộ số mẫu của contract
cd server && go test ./...

# Client: kiểm tra kiểu và lint
cd client && npx tsc -b && npm run lint

# Cả ba phần cùng lúc, trên node local (cần một API riêng, xem mục 12.1)
cd chain && npm run e2e:local
```
