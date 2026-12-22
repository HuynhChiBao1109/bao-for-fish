/**
 * Typed HTTP client for the Bao for Fish API (v1).
 *
 * Each function below is one endpoint: its method, path, request body and
 * response type are the contract the Go server implements. Paths are relative
 * to VITE_API_URL (default http://localhost:4001/api/v1).
 */
import axios, { AxiosError } from "axios";

import type {
  Achievement,
  AuthResult,
  BreedPreview,
  Catalog,
  ChainConfig,
  Envelope,
  FishLocation,
  GameSnapshot,
  JournalEntry,
  JournalKind,
  KeeperStats,
  Listing,
  ListingSort,
  MintVoucherResult,
  Mutation,
  Rarity,
  ShopItem,
  WalletChallenge,
  WaterReading,
} from "./types";

const TOKEN_KEY = "bao-fish-token";

export const API_URL: string = import.meta.env.VITE_API_URL ?? "http://localhost:4001/api/v1";

const http = axios.create({
  baseURL: API_URL,
  timeout: 15_000,
  headers: { "Content-Type": "application/json" },
});

let token: string = window.localStorage.getItem(TOKEN_KEY) ?? "";

http.interceptors.request.use((config) => {
  if (token) config.headers.set("Authorization", `Bearer ${token}`);
  return config;
});

export function getToken(): string {
  return token;
}

export function setToken(next: string | null) {
  token = next ?? "";
  if (token) window.localStorage.setItem(TOKEN_KEY, token);
  else window.localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  /** Machine-readable code from the server, e.g. "TANK_FULL", or "NETWORK_ERROR". */
  code: string;
  status?: number;

  constructor(message: string, code = "API_ERROR", status?: number) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

async function unwrap<T>(promise: Promise<{ data: Envelope<T> }>): Promise<T> {
  try {
    const response = await promise;
    return response.data.data;
  } catch (error) {
    const failure = error as AxiosError<Envelope<never>>;
    const apiError = failure.response?.data?.error;
    if (apiError) throw new ApiError(apiError.message, apiError.code, failure.response?.status);
    if (failure.code === "ECONNABORTED") throw new ApiError("The server took too long to answer. Try again.", "TIMEOUT");
    throw new ApiError("Can't reach the Bao for Fish server. Check that it is running.", "NETWORK_ERROR", failure.response?.status);
  }
}

// ---------------------------------------------------------------------------
// Public
// ---------------------------------------------------------------------------

/** GET /catalog — species, diseases, tank tiers and game rules. */
export const getCatalog = () => unwrap<Catalog>(http.get("/catalog"));

/** GET /chain/config — whether minting is available and on which network. */
export const getChainConfig = () => unwrap<ChainConfig>(http.get("/chain/config"));

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

/** POST /auth/guest — create a guest keeper with a starter tank. */
export const createGuest = () => unwrap<AuthResult>(http.post("/auth/guest"));

/** POST /auth/nonce — get the message a wallet must sign to prove ownership. */
export const requestWalletChallenge = (walletAddress: string) =>
  unwrap<WalletChallenge>(http.post("/auth/nonce", { wallet_address: walletAddress }));

/**
 * POST /auth/verify — exchange a signed challenge for a session.
 * When called with a guest token in the Authorization header and the wallet
 * has no keeper yet, the guest keeper is promoted to that wallet (progress is kept).
 */
export const verifyWallet = (walletAddress: string, signature: string) =>
  unwrap<AuthResult>(http.post("/auth/verify", { wallet_address: walletAddress, signature }));

// ---------------------------------------------------------------------------
// Keeper
// ---------------------------------------------------------------------------

/** GET /bootstrap — the full snapshot for the signed-in keeper. */
export const getBootstrap = () => unwrap<GameSnapshot>(http.get("/bootstrap"));

/** PATCH /player — rename the keeper (2–40 characters). */
export const renamePlayer = (displayName: string) =>
  unwrap<Mutation>(http.patch("/player", { display_name: displayName }));

// ---------------------------------------------------------------------------
// Fish care
// ---------------------------------------------------------------------------

/** POST /fish/:id/feed — give one portion of a food item from the inventory. */
export const feedFish = (fishId: number, foodCode: string) =>
  unwrap<Mutation>(http.post(`/fish/${fishId}/feed`, { food_code: foodCode }));

/** POST /fish/:id/play — raises happiness and bond. */
export const playWithFish = (fishId: number) => unwrap<Mutation>(http.post(`/fish/${fishId}/play`));

/** POST /fish/:id/treat — use one dose of a medicine from the inventory. */
export const treatFish = (fishId: number, medicineCode: string) =>
  unwrap<Mutation>(http.post(`/fish/${fishId}/treat`, { medicine_code: medicineCode }));

/** POST /fish/:id/move — move between the display tank and quarantine. */
export const moveFish = (fishId: number, location: Exclude<FishLocation, "market">) =>
  unwrap<Mutation>(http.post(`/fish/${fishId}/move`, { location }));

/** PATCH /fish/:id — rename a fish (1–24 characters). */
export const renameFish = (fishId: number, name: string) => unwrap<Mutation>(http.patch(`/fish/${fishId}`, { name }));

/** POST /tank/feed-all — feed every hungry fish in the display tank one portion each. */
export const feedAllFish = (foodCode: string) => unwrap<Mutation>(http.post("/tank/feed-all", { food_code: foodCode }));

// ---------------------------------------------------------------------------
// Tank and water
// ---------------------------------------------------------------------------

export type TankSettings = Partial<{
  name: string;
  light_theme: string;
  plant_theme: string;
  toy_theme: string;
  bubbles_enabled: boolean;
  light_on: boolean;
  target_temperature: number;
}>;

/** PATCH /tank — rename, redecorate, switch the light, set the heater target (20–30 °C). */
export const updateTank = (settings: TankSettings) => unwrap<Mutation>(http.patch("/tank", settings));

/** POST /tank/water-change — replace 25 or 50 percent of the water. */
export const changeWater = (percent: 25 | 50) => unwrap<Mutation>(http.post("/tank/water-change", { percent }));

/** POST /tank/clean-filter — rinse the filter media (condition back to 100). */
export const cleanFilter = () => unwrap<Mutation>(http.post("/tank/clean-filter"));

/** POST /tank/test-water — record a reading in the water log. */
export const testWater = () => unwrap<Mutation>(http.post("/tank/test-water"));

/** GET /tank/readings?hours= — water log, oldest first (default 168 hours, max 720). */
export const getWaterReadings = (hours = 168) =>
  unwrap<WaterReading[]>(http.get("/tank/readings", { params: { hours } }));

// ---------------------------------------------------------------------------
// Supplies
// ---------------------------------------------------------------------------

/** GET /shop — every item with what the keeper owns and whether it can be bought. */
export const getShop = () => unwrap<ShopItem[]>(http.get("/shop"));

/** POST /shop/:code/purchase — buy `quantity` packs (1–20) with pearls. */
export const purchaseItem = (code: string, quantity = 1) =>
  unwrap<Mutation>(http.post(`/shop/${code}/purchase`, { quantity }));

// ---------------------------------------------------------------------------
// Hatchery
// ---------------------------------------------------------------------------

/** GET /hatchery/preview — can these two fish breed, and what could hatch? */
export const previewBreeding = (parentAId: number, parentBId: number) =>
  unwrap<BreedPreview>(http.get("/hatchery/preview", { params: { parent_a_id: parentAId, parent_b_id: parentBId } }));

/** POST /hatchery/breed — pair two fish; an egg starts incubating. */
export const breedFish = (parentAId: number, parentBId: number) =>
  unwrap<Mutation>(http.post("/hatchery/breed", { parent_a_id: parentAId, parent_b_id: parentBId }));

/** POST /hatchery/eggs/:id/hatch — hatch a ready egg into a fry (name optional). */
export const hatchEgg = (eggId: number, name?: string) =>
  unwrap<Mutation>(http.post(`/hatchery/eggs/${eggId}/hatch`, { name: name ?? "" }));

// ---------------------------------------------------------------------------
// Market
// ---------------------------------------------------------------------------

export type ListingQuery = Partial<{ rarity: Rarity; species_code: string; sort: ListingSort; mine: boolean }>;

/** GET /market/listings — open listings, filtered and sorted. */
export const getListings = (query: ListingQuery = {}) => unwrap<Listing[]>(http.get("/market/listings", { params: query }));

/** POST /market/listings — put one of your off-chain fish up for sale. */
export const createListing = (fishId: number, pricePearls: number) =>
  unwrap<Mutation>(http.post("/market/listings", { fish_id: fishId, price_pearls: pricePearls }));

/** DELETE /market/listings/:id — take your fish back off the market. */
export const cancelListing = (listingId: number) => unwrap<Mutation>(http.delete(`/market/listings/${listingId}`));

/** POST /market/listings/:id/buy — adopt a listed fish. */
export const buyListing = (listingId: number) => unwrap<Mutation>(http.post(`/market/listings/${listingId}/buy`));

// ---------------------------------------------------------------------------
// Logbook
// ---------------------------------------------------------------------------

export type JournalQuery = Partial<{ limit: number; before_id: number; fish_id: number; kind: JournalKind }>;

/** GET /journal — newest first; page backwards with before_id (limit 1–100, default 40). */
export const getJournal = (query: JournalQuery = {}) => unwrap<JournalEntry[]>(http.get("/journal", { params: query }));

/** POST /daily-tasks/claim — collect pearls for every completed, unclaimed task. */
export const claimDailyTasks = () => unwrap<Mutation>(http.post("/daily-tasks/claim"));

/** GET /achievements — every achievement with progress. */
export const getAchievements = () => unwrap<Achievement[]>(http.get("/achievements"));

/** GET /stats — lifetime keeper statistics. */
export const getStats = () => unwrap<KeeperStats>(http.get("/stats"));

// ---------------------------------------------------------------------------
// Blockchain (wallet keepers only; guests get WALLET_REQUIRED)
// ---------------------------------------------------------------------------

/** POST /fish/:id/mint/voucher — ask the server to sign a mint voucher for this fish. */
export const requestMintVoucher = (fishId: number) => unwrap<MintVoucherResult>(http.post(`/fish/${fishId}/mint/voucher`));

/** POST /fish/:id/mint/confirm — report the mint transaction so the server can verify it on-chain. */
export const confirmMint = (fishId: number, txHash: string) =>
  unwrap<Mutation>(http.post(`/fish/${fishId}/mint/confirm`, { tx_hash: txHash }));

/** POST /chain/sync — re-read on-chain ownership for this wallet and reconcile the tank. */
export const syncChain = () => unwrap<Mutation>(http.post("/chain/sync"));

/** Raw ERC-721 metadata URL for a token (no envelope). */
export const metadataUrl = (tokenId: string) => `${API_URL}/metadata/fish/${tokenId}`;
