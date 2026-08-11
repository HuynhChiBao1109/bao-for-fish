import { create } from "zustand";

export type InventoryItem = {
  id: string;
  name: string;
  icon: string;
  quantity: number;
  nft?: boolean;
};

type GameState = {
  coins: number;
  energy: number;
  maxEnergy: number;
  gardenLevel: number;
  selectedItem: string;
  items: InventoryItem[];

  addCoins: (amount: number) => void;

  restoreEnergy: (amount: number) => void;

  selectItem: (id: string) => void;

  useItem: (id: string) => void;
};

export const useGameStore =
  create<GameState>((set) => ({
    coins: 2480,

    energy: 72,

    maxEnergy: 100,

    gardenLevel: 12,

    selectedItem: "cloud-seed",

    items: [
      {
        id: "cloud-seed",
        name: "Cloud Seed",
        icon: "🌱",
        quantity: 18,
      },

      {
        id: "moon-flower",
        name: "Moon Flower",
        icon: "🌸",
        quantity: 6,
      },

      {
        id: "rainbow-tree",
        name: "Rainbow Tree",
        icon: "🌈",
        quantity: 1,
        nft: true,
      },

      {
        id: "sky-apple",
        name: "Sky Apple",
        icon: "🍎",
        quantity: 24,
      },

      {
        id: "cloud-cat",
        name: "Cloud Cat",
        icon: "🐱",
        quantity: 1,
        nft: true,
      },

      {
        id: "sky-house",
        name: "Sky House",
        icon: "🏡",
        quantity: 1,
        nft: true,
      },
    ],

    addCoins: (amount) =>
      set((state) => ({
        coins: state.coins + amount,
      })),

    restoreEnergy: (amount) =>
      set((state) => ({
        energy: Math.min(
          state.maxEnergy,
          state.energy + amount,
        ),
      })),

    selectItem: (id) =>
      set({
        selectedItem: id,
      }),

    useItem: (id) =>
      set((state) => ({
        items: state.items.map((item) =>
          item.id === id
            ? {
                ...item,
                quantity: Math.max(
                  0,
                  item.quantity - 1,
                ),
              }
            : item,
        ),
      })),
  }));