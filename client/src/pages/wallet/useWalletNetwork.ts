import { useCallback, useEffect, useState } from "react";

import { currentChainId, hasWallet, onWalletChange } from "../../chain/wallet";

export type WalletNetwork = {
  /** A browser wallet (EIP-1193 provider) exists on this page. */
  present: boolean;
  /** False until the wallet has answered once. */
  checked: boolean;
  /** The network the wallet is on right now, or null when it could not be read. */
  chainId: number | null;
  recheck: () => void;
};

/** Which network the browser wallet is on, re-read whenever the keeper switches account or network. */
export function useWalletNetwork(): WalletNetwork {
  const [state, setState] = useState(() => ({ present: hasWallet(), checked: false, chainId: null as number | null }));
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const read = () => {
      void currentChainId().then((chainId) => {
        if (!cancelled) setState({ present: hasWallet(), checked: true, chainId });
      });
    };
    read();
    const stop = onWalletChange(read);
    return () => {
      cancelled = true;
      stop();
    };
  }, [nonce]);

  const recheck = useCallback(() => setNonce((value) => value + 1), []);

  return { ...state, recheck };
}
