/**
 * The one game store.
 *
 * - `snapshot` is the keeper's whole world; every mutation endpoint returns a
 *   fresh one, so pages never patch state by hand: they call `act(...)`.
 * - `revision` increases whenever the snapshot changes; `useResource` uses it
 *   to refetch page-level data (listings, journal, readings, ...).
 */
import { create } from "zustand";

import * as api from "../api/client";
import { ApiError } from "../api/client";
import type { Catalog, ChainConfig, Fish, GameSnapshot, InventoryEntry, ItemCategory, Mutation } from "../api/types";
import type { Tone } from "../lib/water";

export type Toast = {
  id: number;
  tone: Tone;
  title: string;
  detail?: string;
};

type Status = "booting" | "ready" | "offline";

type GameState = {
  status: Status;
  bootError: string;
  snapshot: GameSnapshot | null;
  catalog: Catalog | null;
  chain: ChainConfig | null;
  revision: number;
  /** Key of the action currently in flight, e.g. "feed:12". One at a time. */
  busy: string | null;
  walletBusy: boolean;
  toasts: Toast[];

  boot: () => Promise<void>;
  /** Re-read the snapshot (time passes on the server even when nothing is clicked). */
  refresh: () => Promise<void>;
  /**
   * Run one keeper action. Applies the returned snapshot, shows the outcome as
   * a toast and turns API errors into a toast. Resolves to the mutation, or
   * null when it failed (the error has already been shown).
   */
  act: (key: string, run: () => Promise<Mutation>, options?: { quiet?: boolean }) => Promise<Mutation | null>;
  applySnapshot: (snapshot: GameSnapshot) => void;
  signInWithWallet: () => Promise<boolean>;
  signOut: () => Promise<void>;
  notify: (tone: Tone, title: string, detail?: string) => void;
  dismissToast: (id: number) => void;
};

let toastId = 0;

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong. Try again.";
}

export const useGame = create<GameState>((set, get) => ({
  status: "booting",
  bootError: "",
  snapshot: null,
  catalog: null,
  chain: null,
  revision: 0,
  busy: null,
  walletBusy: false,
  toasts: [],

  async boot() {
    set({ status: "booting", bootError: "" });
    try {
      const [catalog, chain] = await Promise.all([
        api.getCatalog(),
        // Minting is optional: a server without chain settings still runs the game.
        api.getChainConfig().catch(() => null),
      ]);

      let snapshot: GameSnapshot | null = null;
      if (api.getToken()) {
        try {
          snapshot = await api.getBootstrap();
        } catch (error) {
          if (!(error instanceof ApiError) || (error.status !== 401 && error.status !== 404)) throw error;
          api.setToken(null);
        }
      }
      if (!snapshot) {
        const session = await api.createGuest();
        api.setToken(session.token);
        snapshot = session.snapshot;
      }

      set((state) => ({ status: "ready", catalog, chain, snapshot, revision: state.revision + 1 }));
    } catch (error) {
      set({ status: "offline", bootError: errorMessage(error) });
    }
  },

  async refresh() {
    if (get().status !== "ready" || get().busy) return;
    try {
      const snapshot = await api.getBootstrap();
      if (!get().busy) get().applySnapshot(snapshot);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) await get().boot();
    }
  },

  async act(key, run, options) {
    if (get().busy) return null;
    set({ busy: key });
    try {
      const mutation = await run();
      get().applySnapshot(mutation.snapshot);
      const { outcome } = mutation;
      if (!options?.quiet && outcome.message) {
        get().notify(outcome.level_up ? "info" : "good", outcome.message);
      }
      for (const warning of outcome.warnings ?? []) get().notify("warn", warning);
      for (const title of outcome.unlocked_achievements ?? []) get().notify("info", "Achievement unlocked", title);
      return mutation;
    } catch (error) {
      get().notify("bad", errorMessage(error));
      return null;
    } finally {
      set({ busy: null });
    }
  },

  applySnapshot(snapshot) {
    set((state) => ({ snapshot, revision: state.revision + 1 }));
  },

  async signInWithWallet() {
    if (get().walletBusy) return false;
    set({ walletBusy: true });
    try {
      const wallet = await import("../chain/wallet");
      const address = await wallet.connectWallet();
      const challenge = await api.requestWalletChallenge(address);
      const signature = await wallet.signMessage(address, challenge.message);
      const session = await api.verifyWallet(address, signature);
      api.setToken(session.token);
      get().applySnapshot(session.snapshot);
      get().notify(
        "good",
        session.created ? "Wallet connected. Your tank is ready." : "Wallet connected.",
        session.created ? undefined : `Signed in as ${session.snapshot.player.display_name}.`,
      );
      return true;
    } catch (error) {
      get().notify("bad", "Wallet sign-in did not finish.", errorMessage(error));
      return false;
    } finally {
      set({ walletBusy: false });
    }
  },

  async signOut() {
    api.setToken(null);
    await get().boot();
    if (get().status === "ready") get().notify("info", "Signed out.", "You are keeping a guest tank now.");
  },

  notify(tone, title, detail) {
    const id = ++toastId;
    set((state) => ({ toasts: [...state.toasts.slice(-3), { id, tone, title, detail }] }));
    window.setTimeout(() => get().dismissToast(id), tone === "bad" || tone === "warn" ? 6500 : 4200);
  },

  dismissToast(id) {
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
  },
}));

// ---------------------------------------------------------------------------
// Selectors. Pages render inside the shell, which only mounts them once the
// snapshot and catalog exist, so these return non-null values.
// ---------------------------------------------------------------------------

export function useSnapshot(): GameSnapshot {
  return useGame((state) => state.snapshot) as GameSnapshot;
}

export function useCatalog(): Catalog {
  return useGame((state) => state.catalog) as Catalog;
}

export function usePlayer() {
  return useSnapshot().player;
}

export function useTank() {
  return useSnapshot().tank;
}

export function useFishList(): Fish[] {
  return useSnapshot().fish;
}

export function useFishById(id: number | null | undefined): Fish | undefined {
  return useSnapshot().fish.find((fish) => fish.id === id);
}

/** Inventory entries of one category that the keeper actually has in stock. */
export function useStock(category: ItemCategory): InventoryEntry[] {
  return useSnapshot().inventory.filter((entry) => entry.item.category === category && entry.quantity > 0);
}

/** True while the given action key (or any key with that prefix) is running. */
export function useBusy(key?: string): boolean {
  return useGame((state) => (key ? state.busy === key || (state.busy?.startsWith(`${key}:`) ?? false) : state.busy !== null));
}

export function useAct() {
  return useGame((state) => state.act);
}
