import { useEffect } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

import type { Fish } from "../../api/types";
import { useCare } from "../../fish/useCare";
import BreedingStatusPanel from "./BreedingStatusPanel";
import CareSheetPanel from "./CareSheetPanel";
import ConditionPanel from "./ConditionPanel";
import FamilyPanel from "./FamilyPanel";
import HistoryPanel from "./HistoryPanel";
import MarketPanel from "./MarketPanel";
import OwnershipPanel from "./OwnershipPanel";
import ProfileHero from "./ProfileHero";
import styles from "./profile.module.css";

/** Everything about one fish: who it is, how it is doing, and what the keeper can do for it. */
export default function FishProfile({ fish }: { fish: Fish }) {
  const care = useCare(fish);

  useEffect(() => {
    document.title = `${fish.name} | Bao for Fish`;
  }, [fish.name]);

  return (
    <article>
      <Link to="/fish" className={styles.back}>
        <ArrowLeft size={16} aria-hidden="true" />
        All fish
      </Link>

      <ProfileHero fish={fish} care={care} />

      <div className={styles.columns}>
        <div className={styles.column}>
          <ConditionPanel fish={fish} care={care} />
          <HistoryPanel fish={fish} className={styles.history} />
        </div>
        <div className={styles.column}>
          <CareSheetPanel fish={fish} />
          <BreedingStatusPanel fish={fish} />
          <FamilyPanel fish={fish} />
          <OwnershipPanel fish={fish} />
          <MarketPanel fish={fish} />
        </div>
      </div>
    </article>
  );
}
