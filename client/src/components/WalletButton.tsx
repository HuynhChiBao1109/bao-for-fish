import { useState } from "react";

export default function WalletButton() {
  const [address, setAddress] =
    useState<string | null>(null);

  const [loading, setLoading] = useState(false);

  async function connect() {
    const ethereum = (
      window as Window & {
        ethereum?: {
          request: (args: {
            method: string;
          }) => Promise<string[]>;
        };
      }
    ).ethereum;

    if (!ethereum) {
      alert(
        "MetaMask is not installed. Install it to connect your wallet.",
      );

      return;
    }

    try {
      setLoading(true);

      const accounts =
        await ethereum.request({
          method: "eth_requestAccounts",
        });

      setAddress(accounts[0] ?? null);
    } catch {
      // User rejected connection.
    } finally {
      setLoading(false);
    }
  }

  return (
    <button
      className="wallet-button"
      onClick={connect}
      disabled={loading}
    >
      <span className="wallet-dot" />

      {loading
        ? "Connecting..."
        : address
          ? `${address.slice(0, 6)}...${address.slice(-4)}`
          : "Connect Wallet"}
    </button>
  );
}