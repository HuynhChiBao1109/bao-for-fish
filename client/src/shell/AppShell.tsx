import { Suspense, useEffect, useRef } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { BookOpen, Egg, Fish, FlaskConical, Package, Store, Wallet, Waves } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import type { AgendaItem } from "../api/types";
import { shortAddress } from "../lib/format";
import { formatParam, paramShortLabel, rangeTone, waterStatusLabel, waterStatusTone } from "../lib/water";
import { useCatalog, useGame, useSnapshot } from "../state/store";
import { Button, Loading, Pearls, RangeGauge } from "../ui";
import BrandMark from "./BrandMark";
import styles from "./shell.module.css";

type NavItem = {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Agenda items routed to this page show as a badge on its icon. */
  agendaRoute?: AgendaItem["route"];
};

const NAV: NavItem[] = [
  { to: "/tank", label: "Tank", icon: Waves, agendaRoute: "tank" },
  { to: "/fish", label: "Fish", icon: Fish, agendaRoute: "fish" },
  { to: "/water", label: "Water", icon: FlaskConical, agendaRoute: "water" },
  { to: "/hatchery", label: "Hatchery", icon: Egg, agendaRoute: "hatchery" },
  { to: "/supplies", label: "Supplies", icon: Package, agendaRoute: "supplies" },
  { to: "/market", label: "Market", icon: Store },
  { to: "/logbook", label: "Logbook", icon: BookOpen, agendaRoute: "logbook" },
  { to: "/wallet", label: "Wallet", icon: Wallet },
];

const toneClass = { good: styles.toneGood, warn: styles.toneWarn, bad: styles.toneBad, info: "", neutral: "" } as const;

export default function AppShell() {
  const status = useGame((state) => state.status);
  const bootError = useGame((state) => state.bootError);
  const boot = useGame((state) => state.boot);
  const refresh = useGame((state) => state.refresh);

  useEffect(() => {
    void boot();
  }, [boot]);

  // The tank keeps living on the server; pull the latest state every minute
  // and whenever the keeper comes back to the tab.
  useEffect(() => {
    if (status !== "ready") return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [status, refresh]);

  if (status === "booting") {
    return (
      <div className={styles.boot}>
        <BrandMark size={56} />
        <Loading label="Filling the tank" />
        <Toasts />
      </div>
    );
  }

  if (status === "offline") {
    return (
      <div className={styles.boot} role="alert">
        <BrandMark size={56} />
        <h1>The tank is out of reach</h1>
        <p>{bootError}</p>
        <p>
          The game runs on the Bao for Fish server. Start it with <code>docker compose up</code>, then try again.
        </p>
        <Button variant="primary" onClick={() => void boot()}>
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div className={styles.shell}>
      <Rail />
      <div className={styles.main}>
        <VitalsStrip />
        <main className={styles.content}>
          <Suspense fallback={<Loading />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
      <Toasts />
    </div>
  );
}

function Rail() {
  const { agenda, player } = useSnapshot();
  const { pathname } = useLocation();
  const list = useRef<HTMLDivElement>(null);

  // On a phone the bar scrolls sideways; bring the current page's tab into view.
  useEffect(() => {
    list.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [pathname]);

  return (
    <nav className={styles.rail} aria-label="Main">
      <Link to="/tank" className={styles.brand} aria-label="Bao for Fish, go to your tank">
        <BrandMark size={34} />
        bao
      </Link>
      <div className={styles.navList} ref={list}>
        {NAV.map((item) => {
          const waiting = item.agendaRoute ? agenda.filter((entry) => entry.route === item.agendaRoute && entry.severity !== "info") : [];
          const urgent = waiting.some((entry) => entry.severity === "urgent");
          return (
            <NavLink key={item.to} to={item.to} className={styles.navLink}>
              <span className={styles.navIcon}>
                <item.icon size={21} strokeWidth={1.7} aria-hidden="true" />
                {waiting.length > 0 && (
                  <span className={styles.navBadge} data-severity={urgent ? "urgent" : "warn"}>
                    {waiting.length}
                    <span className="visually-hidden"> things need attention</span>
                  </span>
                )}
              </span>
              {item.label}
            </NavLink>
          );
        })}
      </div>
      <Link to="/logbook" className={styles.keeper} title={`${player.display_name}, keeper level ${player.level}`}>
        <span className={styles.keeperAvatar}>{player.display_name.slice(0, 2)}</span>
        Level {player.level}
      </Link>
    </nav>
  );
}

function VitalsStrip() {
  const { tank, player } = useSnapshot();
  const { rules } = useCatalog();
  const walletBusy = useGame((state) => state.walletBusy);
  const signIn = useGame((state) => state.signInWithWallet);
  const water = tank.water;
  const statusTone = waterStatusTone(water.status);
  // Clarity is something you see in the tank itself; the strip shows what you cannot see.
  const ranges = rules.water_ranges.filter((range) => range.param !== "clarity");

  return (
    <header className={styles.strip}>
      <Link to="/water" className={styles.vitals} aria-label={`Water is ${waterStatusLabel(water.status).toLowerCase()}, score ${Math.round(water.score)} of 100. Open the water lab.`}>
        <div className={`${styles.status} ${toneClass[statusTone]}`}>
          <span className={styles.statusWord}>
            <span className={styles.statusDot} aria-hidden="true" />
            {waterStatusLabel(water.status)}
          </span>
          <span className={`${styles.statusNote} num`}>Water score {Math.round(water.score)}</span>
        </div>
        {ranges.map((range) => {
          const value = water[range.param];
          return (
            <div key={range.param} className={`${styles.vital} ${toneClass[rangeTone(value, range)]}`} title={`${range.label}: ideal ${range.ideal_min}–${range.ideal_max} ${range.unit}`}>
              <div className={styles.vitalTop}>
                <span className={styles.vitalLabel}>{paramShortLabel[range.param]}</span>
                <span className={`${styles.vitalValue} num`}>
                  {formatParam(range.param, value)}
                  {range.unit && <small>{range.unit}</small>}
                </span>
              </div>
              <RangeGauge value={value} range={range} size="compact" />
            </div>
          );
        })}
      </Link>

      <div className={styles.stripAside}>
        <Link to="/supplies" className={styles.pearlLink} title="Your pearls. Open supplies.">
          <Pearls amount={player.pearls} />
        </Link>
        {player.is_guest ? (
          <Button size="sm" variant="secondary" icon={<Wallet size={15} aria-hidden="true" />} busy={walletBusy} onClick={() => void signIn()}>
            <span className={styles.walletLabel}>Connect wallet</span>
          </Button>
        ) : (
          <Link to="/wallet" className={styles.walletChip} title={player.wallet_address}>
            <i aria-hidden="true" />
            <span className="num">{shortAddress(player.wallet_address)}</span>
          </Link>
        )}
      </div>
    </header>
  );
}

function Toasts() {
  const toasts = useGame((state) => state.toasts);
  const dismiss = useGame((state) => state.dismissToast);

  return (
    <div className={styles.toasts} role="status" aria-live="polite">
      {toasts.map((toast) => (
        <button key={toast.id} type="button" className={styles.toast} data-tone={toast.tone} onClick={() => dismiss(toast.id)} title="Dismiss">
          <strong>{toast.title}</strong>
          {toast.detail && <span>{toast.detail}</span>}
        </button>
      ))}
    </div>
  );
}
