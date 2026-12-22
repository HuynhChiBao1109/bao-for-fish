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

      {/*
        Two columns on a wide screen: the fish's own life on the left, reference
        and ownership on the right. On a narrow screen they merge into one stream
        whose order is set in the stylesheet (see .columns in profile.module.css).
      */}
      <div className={styles.columns}>
        <div className={styles.column}>
          <div data-part="condition">
            <ConditionPanel fish={fish} care={care} />
          </div>
          <div data-part="family">
            <FamilyPanel fish={fish} />
          </div>
          <div data-part="history">
            <HistoryPanel fish={fish} />
          </div>
        </div>
        <div className={styles.column}>
          <div data-part="sheet">
            <CareSheetPanel fish={fish} />
          </div>
          <div data-part="breeding">
            <BreedingStatusPanel fish={fish} />
          </div>
          <div data-part="ownership">
            <OwnershipPanel fish={fish} />
          </div>
          <div data-part="market">
            <MarketPanel fish={fish} />
          </div>
        </div>
      </div>
    </article>
  );
}
