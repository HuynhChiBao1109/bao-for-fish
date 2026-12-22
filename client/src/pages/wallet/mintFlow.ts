/**
 * The three-step mint, kept outside React so it survives the dialog closing:
 *
 *   1. the server signs a voucher            (api.requestMintVoucher)
 *   2. the keeper's wallet sends it on-chain (wallet.mintFish)
 *   3. the server verifies the transaction   (api.confirmMint, through the store's act)
 *
 * One flow per fish. The dialog only renders what is in here.
 */
import { create } from "zustand";

import * as api from "../../api/client";
import { ApiError } from "../../api/client";
import type { Mutation, MintVoucherResult } from "../../api/types";
import { mintFish, WalletError } from "../../chain/wallet";
import { useGame } from "../../state/store";
import { clearPendingTx, savePendingTx } from "./pendingMints";

export type MintStep = 1 | 2 | 3;

/**
 * idle → voucher → wallet (prompt open) → confirming (sent, waiting for a block)
 * → verifying → done, or "failed" at `failedStep`.
 */
export type MintPhase = "idle" | "voucher" | "wallet" | "confirming" | "verifying" | "done" | "failed";

/** "stopped" = the keeper closed the wallet prompt; nothing was sent, nothing went wrong. */
export type StepState = "waiting" | "active" | "done" | "failed" | "stopped";

export type MintFlow = {
  phase: MintPhase;
  failedStep: MintStep | null;
  error: string;
  rejected: boolean;
  /** Set as soon as the wallet has broadcast the transaction. */
  txHash: string;
  tokenId: string;
  voucher: MintVoucherResult | null;
  /** This flow picked up a transaction sent in an earlier visit. */
  resumed: boolean;
};

export const IDLE_FLOW: MintFlow = {
  phase: "idle",
  failedStep: null,
  error: "",
  rejected: false,
  txHash: "",
  tokenId: "",
  voucher: null,
  resumed: false,
};

type MintFlowStore = {
  flows: Record<number, MintFlow>;
  /** Run the flow from a step. Ignored while that fish's flow is already running. */
  start: (fishId: number, from: MintStep, resumeTx?: string) => void;
  /** Forget a finished or failed flow. */
  clear: (fishId: number) => void;
};

export function isRunning(flow: MintFlow | undefined): boolean {
  return flow !== undefined && (flow.phase === "voucher" || flow.phase === "wallet" || flow.phase === "confirming" || flow.phase === "verifying");
}

export function stepStates(flow: MintFlow): [StepState, StepState, StepState] {
  switch (flow.phase) {
    case "voucher":
      return ["active", "waiting", "waiting"];
    case "wallet":
    case "confirming":
      return ["done", "active", "waiting"];
    case "verifying":
      return ["done", "done", "active"];
    case "done":
      return ["done", "done", "done"];
    case "failed": {
      const failed: StepState = flow.rejected ? "stopped" : "failed";
      if (flow.failedStep === 1) return [failed, "waiting", "waiting"];
      if (flow.failedStep === 2) return ["done", failed, "waiting"];
      return ["done", "done", failed];
    }
    default:
      // Idle with a transaction hash: steps 1 and 2 happened in an earlier visit.
      return flow.txHash ? ["done", "done", "waiting"] : ["waiting", "waiting", "waiting"];
  }
}

function errorText(failure: unknown, fallback: string): string {
  return failure instanceof Error && failure.message ? failure.message : fallback;
}

/** A voucher is only good until its deadline; leave half a minute to get it into a block. */
function voucherExpired(mint: MintVoucherResult): boolean {
  return Number(mint.voucher.deadline) * 1000 <= Date.now() + 30_000;
}

/**
 * The wallet and the server may read the chain through different nodes, so the
 * server can be a block behind the wallet. "Not in a block yet" is worth a few
 * more tries; every other answer is final.
 */
const CONFIRM_ATTEMPTS = 6;
const CONFIRM_PAUSE_MS = 2500;

async function confirmWithPatience(fishId: number, txHash: string): Promise<Mutation> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await api.confirmMint(fishId, txHash);
    } catch (failure) {
      const waiting = failure instanceof ApiError && failure.code === "TX_NOT_CONFIRMED";
      if (!waiting || attempt >= CONFIRM_ATTEMPTS) throw failure;
      await new Promise((resolve) => setTimeout(resolve, CONFIRM_PAUSE_MS));
    }
  }
}

/** The transaction can never mint this fish: it reverted, or it minted something else. */
function isDeadTransaction(failure: unknown): boolean {
  return failure instanceof ApiError && (failure.code === "TX_FAILED" || failure.code === "MINT_MISMATCH");
}

/**
 * A fish that is "Mint pending" may already be minted: the transaction went
 * through in another browser, or before this one lost its notes. A second
 * voucher would only buy a transaction the contract refuses, so ask the chain
 * first. Any trouble here is not an answer; the mint then goes on as usual.
 */
async function alreadyMintedOnChain(fishId: number): Promise<boolean> {
  const game = useGame.getState();
  const fish = game.snapshot?.fish.find((entry) => entry.id === fishId);
  if (fish?.chain.status !== "pending") return false;
  try {
    const { snapshot } = await api.syncChain();
    game.applySnapshot(snapshot);
    return snapshot.fish.find((entry) => entry.id === fishId)?.chain.status === "minted";
  } catch {
    return false;
  }
}

export const useMintFlow = create<MintFlowStore>((set, get) => ({
  flows: {},

  start(fishId, from, resumeTx) {
    if (isRunning(get().flows[fishId])) return;
    void run(fishId, from, resumeTx);
  },

  clear(fishId) {
    if (isRunning(get().flows[fishId])) return;
    set((state) => {
      const flows = { ...state.flows };
      delete flows[fishId];
      return { flows };
    });
  },
}));

async function run(fishId: number, from: MintStep, resumeTx?: string) {
  const patch = (changes: Partial<MintFlow>) => {
    useMintFlow.setState((state) => ({ flows: { ...state.flows, [fishId]: { ...(state.flows[fishId] ?? IDLE_FLOW), ...changes } } }));
  };
  const fail = (step: MintStep, error: string, rejected = false) => patch({ phase: "failed", failedStep: step, error, rejected });

  const chain = useGame.getState().chain;
  if (!chain || !chain.enabled) {
    fail(1, "Minting is not switched on for this server.");
    return;
  }

  const before = useMintFlow.getState().flows[fishId] ?? IDLE_FLOW;
  let voucher = before.voucher;
  let txHash = resumeTx ?? before.txHash;

  let step: MintStep = from;
  if (step === 3 && !txHash) step = 1;
  if (step === 2 && (!voucher || voucherExpired(voucher))) step = 1;
  if (resumeTx) patch({ resumed: true });

  if (step === 1) {
    patch({ phase: "voucher", failedStep: null, error: "", rejected: false, txHash: "", tokenId: "", voucher: null, resumed: false });
    if (await alreadyMintedOnChain(fishId)) {
      clearPendingTx(fishId);
      patch({ phase: "done" });
      return;
    }
    try {
      voucher = await api.requestMintVoucher(fishId);
    } catch (failure) {
      fail(1, errorText(failure, "The server could not sign a voucher."));
      return;
    }
    patch({ voucher, tokenId: voucher.voucher.token_id });
    // The fish is "Mint pending" from here on; let the rest of the app see that.
    void useGame.getState().refresh();
    step = 2;
  }

  if (step === 2) {
    if (!voucher) {
      fail(1, "The voucher was lost. Start again.");
      return;
    }
    clearPendingTx(fishId);
    patch({ phase: "wallet", failedStep: null, error: "", rejected: false, txHash: "", resumed: false });
    try {
      txHash = await mintFish(chain, voucher, (hash) => {
        savePendingTx(fishId, hash);
        patch({ phase: "confirming", txHash: hash });
      });
    } catch (failure) {
      const rejected = failure instanceof WalletError && failure.code === "REJECTED";
      fail(2, errorText(failure, "The mint transaction failed."), rejected);
      return;
    }
    savePendingTx(fishId, txHash);
  }

  patch({ phase: "verifying", failedStep: null, error: "", rejected: false, txHash });
  let reason = "";
  let dead = false;
  const result = await useGame.getState().act(`mint:${fishId}`, async () => {
    try {
      return await confirmWithPatience(fishId, txHash);
    } catch (failure) {
      reason = errorText(failure, "");
      dead = isDeadTransaction(failure);
      throw failure;
    }
  });
  if (!result) {
    if (dead) {
      // Verifying this hash again cannot succeed, so "Try again" starts from a fresh voucher.
      clearPendingTx(fishId);
      patch({ txHash: "" });
    }
    fail(3, reason || "Another action was still running, so the mint was not verified yet.");
    return;
  }
  clearPendingTx(fishId);
  patch({ phase: "done" });
}
