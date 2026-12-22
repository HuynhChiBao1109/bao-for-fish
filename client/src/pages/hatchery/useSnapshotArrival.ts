import { useEffect, useState } from "react";

import { useGame } from "../../state/store";

/**
 * The moment (client clock, ms) the current snapshot arrived. Countdowns
 * measure elapsed time from here, so they depend on how fast the client's
 * clock runs but not on what time it shows.
 *
 * A page that uses this should call the store's `refresh()` when it mounts:
 * until a snapshot arrives while the hook is listening, the mount time stands in.
 */
export function useSnapshotArrival(): number {
  const [arrivedAt, setArrivedAt] = useState(() => Date.now());

  useEffect(
    () =>
      useGame.subscribe((state, previous) => {
        if (state.snapshot !== previous.snapshot) setArrivedAt(Date.now());
      }),
    [],
  );

  return arrivedAt;
}
