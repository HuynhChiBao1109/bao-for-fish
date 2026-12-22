import type { ReactNode } from "react";

import type { Fish } from "../api/types";
import FishSprite from "./FishSprite";
import styles from "./fish.module.css";

type FishPlateProps = {
  fish: Pick<Fish, "look" | "disease" | "stage" | "name">;
  /** sm 64px tall (rows), md 120px (cards), lg 220px (profile). */
  size?: "sm" | "md" | "lg";
  animated?: boolean;
  muted?: boolean;
  /** Corner overlays such as tags. */
  children?: ReactNode;
  className?: string;
};

const spriteWidth = { sm: 62, md: 128, lg: 240 } as const;
const stageScale = { fry: 0.55, juvenile: 0.78, adult: 1 } as const;

/**
 * A small window of lit water with a fish in it — the portrait frame used
 * wherever a fish appears outside the main tank.
 */
export default function FishPlate({ fish, size = "md", animated = false, muted = false, children, className }: FishPlateProps) {
  return (
    <div className={[styles.plate, className].filter(Boolean).join(" ")} data-size={size}>
      <FishSprite look={fish.look} size={Math.round(spriteWidth[size] * stageScale[fish.stage])} disease={fish.disease} animated={animated} muted={muted} />
      {children && <div className={styles.plateOverlay}>{children}</div>}
    </div>
  );
}
