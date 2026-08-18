import axios, { AxiosError } from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? "http://localhost:8080/api/v1",
  timeout: 10_000,
  headers: { "Content-Type": "application/json" },
});

let activeWallet = window.localStorage.getItem("bao-fish-wallet") ?? "";

api.interceptors.request.use((config) => {
  if (activeWallet) {
    config.headers.set("X-Wallet-Address", activeWallet);
  }
  return config;
});

export type APIPlayer = {
  id: number;
  wallet_address: string;
  display_name: string;
  pearls: number;
  level: number;
  xp: number;
};

export type APIFishNFT = {
  id: number;
  aquarium_id: number;
  owner_id: number;
  token_id: string;
  contract_address: string;
  chain_id: number;
  name: string;
  species: string;
  rarity: "legendary" | "epic" | "rare" | "common";
  color: string;
  accent: string;
  level: number;
  xp: number;
  hunger: number;
  cleanliness: number;
  happiness: number;
  bond: number;
  in_tank: boolean;
  metadata_uri?: string;
  image_url?: string;
};

export type APIDecoration = {
  id: number;
  code: string;
  name: string;
  category: "light" | "plant" | "toy";
  rarity: string;
  icon: string;
  pearl_cost: number;
  bonus_type?: string;
  bonus: number;
};

export type APIPlayerDecoration = {
  id: number;
  player_id: number;
  decoration_id: number;
  decoration: APIDecoration;
  quantity: number;
};

export type APIAquarium = {
  id: number;
  player_id: number;
  name: string;
  water_quality: number;
  temperature: number;
  light_theme: "aqua" | "sunset" | "moon";
  plant_theme: "kelp" | "coral" | "lotus";
  toy_theme: "hoop" | "castle" | "chest";
  bubbles_enabled: boolean;
  fish: APIFishNFT[];
};

export type APIDailyTask = {
  id: number;
  code: string;
  title: string;
  target: number;
  progress: number;
  reward_pearls: number;
  completed: boolean;
  claimed: boolean;
};

export type GameSnapshot = {
  player: APIPlayer;
  aquarium: APIAquarium;
  inventory: APIPlayerDecoration[];
  daily_tasks: APIDailyTask[];
};

type Envelope<T> = {
  success: boolean;
  data: T;
  error?: { code: string; message: string };
};

type ConnectResult = {
  snapshot: GameSnapshot;
  created: boolean;
};

export class GameAPIError extends Error {
  code: string;
  status?: number;

  constructor(message: string, code = "API_ERROR", status?: number) {
    super(message);
    this.name = "GameAPIError";
    this.code = code;
    this.status = status;
  }
}

export function setAPIWallet(address: string | null) {
  activeWallet = address ?? "";
  if (address) {
    window.localStorage.setItem("bao-fish-wallet", address);
  } else {
    window.localStorage.removeItem("bao-fish-wallet");
  }
}

export function savedWallet() {
  return activeWallet || null;
}

export async function connectWalletSession(walletAddress: string, displayName = "Alex") {
  setAPIWallet(walletAddress);
  return request<ConnectResult>(api.post("/session/wallet", { wallet_address: walletAddress, display_name: displayName }));
}

export async function getDemoBootstrap() {
  return request<GameSnapshot>(api.get("/demo/bootstrap"));
}

export async function getBootstrap() {
  return request<GameSnapshot>(api.get("/bootstrap"));
}

export async function careForFish(fishID: number, action: "feed" | "clean" | "play") {
  return request<APIFishNFT>(api.post(`/fish/${fishID}/care`, { action }));
}

export async function saveAquarium(aquariumID: number, settings: Partial<Pick<APIAquarium, "name" | "light_theme" | "plant_theme" | "toy_theme" | "bubbles_enabled">>) {
  return request<APIAquarium>(api.patch(`/aquariums/${aquariumID}`, settings));
}

export async function getDecorationCatalog() {
  return request<Array<{ decoration: APIDecoration; owned: boolean; quantity: number }>>(api.get("/decorations"));
}

export async function purchaseDecoration(code: string) {
  return request<APIPlayerDecoration>(api.post(`/decorations/${code}/purchase`));
}

export async function claimDailyRewards() {
  return request<{ claimed_tasks: APIDailyTask[]; reward_pearls: number }>(api.post("/daily-tasks/claim"));
}

async function request<T>(promise: Promise<{ data: Envelope<T> }>): Promise<T> {
  try {
    const response = await promise;
    return response.data.data;
  } catch (error) {
    const axiosError = error as AxiosError<Envelope<never>>;
    const apiError = axiosError.response?.data.error;
    throw new GameAPIError(
      apiError?.message ?? (axiosError.code === "ECONNABORTED" ? "The backend is taking too long to respond." : "Unable to connect to the Bao for Fish API."),
      apiError?.code ?? axiosError.code ?? "NETWORK_ERROR",
      axiosError.response?.status,
    );
  }
}
