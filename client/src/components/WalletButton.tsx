import { useEffect, useState } from "react";

type EthereumProvider = {
  request: (args: { method: string }) => Promise<string[]>;
  on?: (event: "accountsChanged", handler: (accounts: string[]) => void) => void;
  removeListener?: (event: "accountsChanged", handler: (accounts: string[]) => void) => void;
};

type WalletButtonProps = {
  address: string | null;
  syncing?: boolean;
  onConnected: (address: string) => Promise<void> | void;
  onDisconnected: () => void;
  onError: (message: string) => void;
};

function provider() {
  return (window as Window & { ethereum?: EthereumProvider }).ethereum;
}

export default function WalletButton({ address, syncing = false, onConnected, onDisconnected, onError }: WalletButtonProps) {
  const [walletLoading, setWalletLoading] = useState(false);

  useEffect(() => {
    const ethereum = provider();
    if (!ethereum?.on) return;

    const handleAccounts = (accounts: string[]) => {
      const nextAddress = accounts[0];
      if (nextAddress) {
        void onConnected(nextAddress);
      } else {
        onDisconnected();
      }
    };

    ethereum.on("accountsChanged", handleAccounts);
    return () => ethereum.removeListener?.("accountsChanged", handleAccounts);
  }, [onConnected, onDisconnected]);

  async function connect() {
    const ethereum = provider();
    if (!ethereum) {
      onError("Install MetaMask to connect your wallet. You can still explore in demo mode.");
      return;
    }

    try {
      setWalletLoading(true);
      const accounts = await ethereum.request({ method: "eth_requestAccounts" });
      if (accounts[0]) {
        await onConnected(accounts[0]);
      }
    } catch {
      onError("The wallet connection request was cancelled.");
    } finally {
      setWalletLoading(false);
    }
  }

  const loading = walletLoading || syncing;

  return (
    <button className={`wallet-button ${address ? "wallet-button--connected" : ""}`} onClick={connect} disabled={loading} title={address ?? "Connect MetaMask"}>
      <span className="wallet-icon" aria-hidden="true">◇</span>
      <span>{loading ? "Syncing..." : address ? `${address.slice(0, 5)}...${address.slice(-4)}` : "Connect wallet"}</span>
      {address && <i />}
    </button>
  );
}
