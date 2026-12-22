/**
 * Remembers, in this browser, the mint transaction a keeper already sent for a
 * fish. If the page is closed between "transaction sent" and "server verified",
 * finishing the mint later verifies that transaction instead of sending (and
 * paying for) a second one.
 */
const STORAGE_KEY = "bao-fish-mint-tx";

function readAll(): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, string>) {
  try {
    if (Object.keys(all).length === 0) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Storage can be full or switched off; the mint itself does not depend on it.
  }
}

export function readPendingTx(fishId: number): string {
  const hash = readAll()[String(fishId)];
  return typeof hash === "string" ? hash : "";
}

export function savePendingTx(fishId: number, txHash: string) {
  writeAll({ ...readAll(), [String(fishId)]: txHash });
}

export function clearPendingTx(fishId: number) {
  const all = readAll();
  delete all[String(fishId)];
  writeAll(all);
}
