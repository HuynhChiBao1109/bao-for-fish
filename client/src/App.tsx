import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

import heroArtwork from "./assets/bao-fish-hero.png";
import WalletButton from "./components/WalletButton";
import {
  careForFish as careForFishAPI,
  claimDailyRewards,
  connectWalletSession,
  getBootstrap,
  getDemoBootstrap,
  savedWallet,
  saveAquarium,
  setAPIWallet,
} from "./services/gameApi";
import type { APIFishNFT, GameSnapshot } from "./services/gameApi";

gsap.registerPlugin(useGSAP, ScrollTrigger);

const icons = {
  home: <><path d="m3 11 9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M9 20v-6h6v6"/></>,
  aquarium: <><path d="M3 6h18v11a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3Z"/><path d="M3 14c3-2 5 2 8 0s5-2 10 0"/><path d="M8 10h.01"/></>,
  collection: <><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></>,
  market: <><path d="M6 8V6a6 6 0 0 1 12 0v2"/><path d="M4 8h16l1 13H3Z"/></>,
  compass: <><circle cx="12" cy="12" r="9"/><path d="m16 8-2.2 5.8L8 16l2.2-5.8Z"/></>,
  bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></>,
  chevron: <path d="m9 18 6-6-6-6"/>,
  arrow: <><path d="M5 12h14"/><path d="m14 7 5 5-5 5"/></>,
  sparkles: <><path d="m12 3-1 3-3 1 3 1 1 3 1-3 3-1-3-1Z"/><path d="m18 14-.8 2.2L15 17l2.2.8L18 20l.8-2.2L21 17l-2.2-.8Z"/><path d="m5 13-.7 1.3L3 15l1.3.7L5 17l.7-1.3L7 15l-1.3-.7Z"/></>,
  heart: <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/>,
  food: <><path d="M12 21V8"/><path d="M7 3v4a5 5 0 0 0 10 0V3"/><path d="M7 3v4"/><path d="M12 3v5"/><path d="M17 3v4"/></>,
  drop: <path d="M12 2S5 10 5 15a7 7 0 0 0 14 0c0-5-7-13-7-13Z"/>,
  play: <><path d="M8 12h8"/><path d="M12 8v8"/><path d="M8 6h8a6 6 0 0 1 6 6v1a4 4 0 0 1-7 2.6L13 14h-2l-2 1.6A4 4 0 0 1 2 13v-1a6 6 0 0 1 6-6Z"/></>,
  shield: <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/></>,
  plus: <><path d="M12 5v14"/><path d="M5 12h14"/></>,
  check: <path d="m5 12 4 4L19 6"/>,
  info: <><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/></>,
  external: <><path d="M15 4h5v5"/><path d="m10 14 10-10"/><path d="M18 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6"/></>,
  menu: <><path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/></>,
  close: <><path d="m6 6 12 12"/><path d="M18 6 6 18"/></>,
  search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
  filter: <><path d="M4 6h16"/><path d="M7 12h10"/><path d="M10 18h4"/></>,
} as const;

function Icon({ name, size = 20 }: { name: keyof typeof icons; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {icons[name]}
    </svg>
  );
}

type Page = "home" | "aquarium" | "collection" | "market";
type DataMode = "demo" | "real";

const DATA_MODE_STORAGE_KEY = "bao-fish-data-mode";

function savedDataMode(): DataMode {
  const saved = window.localStorage.getItem(DATA_MODE_STORAGE_KEY);
  if (saved === "demo" || saved === "real") return saved;
  return savedWallet() ? "real" : "demo";
}

type Fish = {
  id: number;
  name: string;
  species: string;
  emoji: string;
  rarity: "Legendary" | "Epic" | "Rare" | "Common";
  level: number;
  mood: string;
  color: string;
  accent: string;
  token: string;
  xp: number;
  hunger: number;
  cleanliness: number;
  happiness: number;
  bond: number;
};

type TankDecor = {
  light: "aqua" | "sunset" | "moon";
  plant: "kelp" | "coral" | "lotus";
  toy: "hoop" | "castle" | "chest";
  bubbles: boolean;
};

const fallbackFish: Fish[] = [
  { id: 183, name: "Bao", species: "Cloudscale Fish", emoji: "🐠", rarity: "Legendary", level: 12, mood: "Feeling happy", color: "#d6f6ef", accent: "#54bfae", token: "#0183", xp: 1120, hunger: 76, cleanliness: 92, happiness: 84, bond: 72 },
  { id: 247, name: "Cloud", species: "Azurefin Fish", emoji: "🐟", rarity: "Epic", level: 8, mood: "Sleepy", color: "#dcecff", accent: "#679fe5", token: "#0247", xp: 720, hunger: 81, cleanliness: 88, happiness: 79, bond: 64 },
  { id: 502, name: "Sunny", species: "Firetail Fish", emoji: "🐡", rarity: "Rare", level: 6, mood: "Hungry", color: "#fff0d6", accent: "#efa95f", token: "#0502", xp: 520, hunger: 59, cleanliness: 85, happiness: 75, bond: 57 },
  { id: 714, name: "Moss", species: "Deepwood Fish", emoji: "🐠", rarity: "Common", level: 3, mood: "Exploring", color: "#e3f3df", accent: "#7cae71", token: "#0714", xp: 240, hunger: 72, cleanliness: 91, happiness: 82, bond: 49 },
];

function mapAPIFish(item: APIFishNFT, index = 0): Fish {
  const rarity: Record<APIFishNFT["rarity"], Fish["rarity"]> = {
    legendary: "Legendary",
    epic: "Epic",
    rare: "Rare",
    common: "Common",
  };
  const emojis = ["🐠", "🐟", "🐡", "🐠"];
  const tokenNumber = item.token_id.split("-").at(-1) ?? item.token_id;

  return {
    id: item.id,
    name: item.name,
    species: item.species,
    emoji: emojis[index % emojis.length],
    rarity: rarity[item.rarity],
    level: item.level,
    mood: item.hunger < 65 ? "Hungry" : item.happiness >= 82 ? "Feeling happy" : "Exploring",
    color: item.color,
    accent: item.accent,
    token: `#${tokenNumber}`,
    xp: item.xp,
    hunger: item.hunger,
    cleanliness: item.cleanliness,
    happiness: item.happiness,
    bond: item.bond,
  };
}

function careState(item: Fish) {
  return { food: item.hunger, water: item.cleanliness, joy: item.happiness };
}

const navigation: { id: Page; label: string; icon: keyof typeof icons }[] = [
  { id: "home", label: "Bao's Home", icon: "home" },
  { id: "aquarium", label: "Aquarium", icon: "aquarium" },
  { id: "collection", label: "Collection", icon: "collection" },
  { id: "market", label: "Coral Market", icon: "market" },
];

function Progress({ value, color }: { value: number; color?: string }) {
  return <span className="meter"><span style={{ width: `${value}%`, background: color }} /></span>;
}

function FishArtwork({ item, compact = false }: { item: Fish; compact?: boolean }) {
  return (
    <div className={`fish-art ${compact ? "fish-art--compact" : ""}`} style={{ "--fish-bg": item.color, "--fish-accent": item.accent } as CSSProperties}>
      <span className="fish-bubble fish-bubble--one" />
      <span className="fish-bubble fish-bubble--two" />
      <span className="fish-shadow" />
      <span className="fish-emoji" role="img" aria-label={item.species}>{item.emoji}</span>
      <span className="plant plant--one" />
      <span className="plant plant--two" />
    </div>
  );
}

function AnimatedFish({ item, index, selected, onSelect }: { item: Fish; index: number; selected: boolean; onSelect: () => void }) {
  const swimStyle = {
    "--swim-duration": `${15 + index * 3}s`,
    "--swim-delay": `${-index * 5.2}s`,
    "--swim-top": `${17 + index * 17}%`,
    "--swim-size": `${index === 0 ? 130 : 96 + (index % 2) * 18}px`,
    "--fish-main": item.accent,
    "--fish-soft": item.color,
  } as CSSProperties;

  return (
    <button
      className={`swimming-fish swimming-fish--lane-${index + 1} ${selected ? "selected" : ""}`}
      style={swimStyle}
      onClick={onSelect}
      aria-label={`Select ${item.name}, NFT ${item.token}`}
    >
      <span className="swimming-fish-name"><b>{item.name}</b>{item.token}</span>
      <svg viewBox="0 0 190 110" role="img" aria-hidden="true">
        <defs>
          <linearGradient id={`fish-body-${item.id}`} x1="45" y1="18" x2="153" y2="90" gradientUnits="userSpaceOnUse">
            <stop stopColor={item.color} />
            <stop offset="1" stopColor={item.accent} />
          </linearGradient>
          <filter id={`fish-shadow-${item.id}`} x="-30%" y="-30%" width="160%" height="180%">
            <feDropShadow dx="0" dy="7" stdDeviation="5" floodColor="#0d4d56" floodOpacity=".18" />
          </filter>
        </defs>
        <g filter={`url(#fish-shadow-${item.id})`}>
          <path className="cartoon-tail" d="M53 54 16 25C8 19 4 25 9 40l5 14-5 15c-5 16-1 21 7 15l37-30Z" fill={item.accent} />
          <path className="cartoon-tail-detail" d="m21 33 31 21-30 21c4-13 4-29-1-42Z" fill={item.color} opacity=".75" />
          <ellipse cx="105" cy="54" rx="58" ry="36" fill={`url(#fish-body-${item.id})`} />
          <path className="cartoon-fin" d="M91 28c9-19 29-20 39-4-15-4-26 0-39 4Z" fill={item.accent} opacity=".85" />
          <path className="cartoon-fin cartoon-fin--bottom" d="M92 79c10 18 28 19 38 4-14 3-26-1-38-4Z" fill={item.accent} opacity=".75" />
          <path d="M142 68c-7 8-18 12-26 8 8-8 17-11 26-8Z" fill="#fff" opacity=".28" />
          <circle cx="143" cy="44" r="10" fill="#fff" />
          <circle cx="146" cy="44" r="5.5" fill="#173f48" />
          <circle cx="148" cy="41.5" r="1.8" fill="#fff" />
          <path d="M160 60c6 3 10 2 14-1" fill="none" stroke="#236269" strokeWidth="2.5" strokeLinecap="round" opacity=".7" />
          <circle cx="132" cy="61" r="3" fill="#ef9f91" opacity=".45" />
          <path d="M76 43c13 8 14 17 0 25" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity=".25" />
        </g>
      </svg>
    </button>
  );
}

function AquariumWorld({ decor, items, selected, onSelect, onDecorate }: { decor: TankDecor; items: Fish[]; selected: Fish; onSelect: (item: Fish) => void; onDecorate: () => void }) {
  return (
    <article className={`animated-tank tank-light--${decor.light}`}>
      <div className="tank-glass-shine" />
      <div className="tank-waterline"><span /><span /><span /></div>
      <div className="tank-light-beam tank-light-beam--one" />
      <div className="tank-light-beam tank-light-beam--two" />
      <div className="tank-caustics"><i /><i /><i /></div>

      {decor.bubbles && (
        <div className="tank-bubbles" aria-hidden="true">
          {Array.from({ length: 12 }, (_, index) => <i key={index} style={{ "--bubble-index": index } as CSSProperties} />)}
        </div>
      )}

      <div className={`tank-plants tank-plants--${decor.plant}`} aria-hidden="true">
        <span /><span /><span /><span /><span />
      </div>

      <div className={`tank-toy tank-toy--${decor.toy}`} aria-label="Toy placed in the aquarium">
        {decor.toy === "hoop" && <><span className="toy-hoop" /><small>CORAL HOOP</small></>}
        {decor.toy === "castle" && <><span className="toy-castle">♜</span><small>SAND CASTLE</small></>}
        {decor.toy === "chest" && <><span className="toy-chest">✦</span><small>PEARL CHEST</small></>}
      </div>

      <div className="tank-sand"><i /><i /><i /></div>

      {items.map((item, index) => (
        <AnimatedFish key={item.id} item={item} index={index} selected={selected.id === item.id} onSelect={() => onSelect(item)} />
      ))}

      <div className="tank-toolbar">
        <span className="tank-status"><i /> Crystal clear · 26°C</span>
        <div><span className="tank-nft-count"><Icon name="shield" size={14} /> {items.length} NFT in tank</span><button onClick={onDecorate}><Icon name="sparkles" size={15} /> Decorate</button></div>
      </div>

      <div className="tank-selected-card">
        <span className="tank-selected-avatar">{selected.emoji}</span>
        <div><small>SELECTED · NFT {selected.token}</small><strong>{selected.name}</strong><span>{selected.species} · Lv. {selected.level}</span></div>
        <button onClick={() => onSelect(selected)} aria-label={`Interact with ${selected.name}`}><Icon name="heart" size={16} /></button>
      </div>

      <div className="tank-fish-dock" aria-label="Select a fish in the aquarium">
        {items.map((item) => (
          <button key={item.id} className={selected.id === item.id ? "active" : ""} onClick={() => onSelect(item)} title={`${item.name} ${item.token}`}>
            <span>{item.emoji}</span><i />
          </button>
        ))}
      </div>
    </article>
  );
}

export default function App() {
  const appShellRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState<Page>(() => {
    const hash = window.location.hash.replace("#", "");
    return (["home", "aquarium", "collection", "market"] as Page[]).includes(hash as Page) ? hash as Page : "home";
  });
  const [fish, setFish] = useState<Fish[]>(fallbackFish);
  const [selectedFish, setSelectedFish] = useState(fallbackFish[0]);
  const [fishModalOpen, setFishModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [claimed, setClaimed] = useState(false);
  const [notice, setNotice] = useState("");
  const [care, setCare] = useState(careState(fallbackFish[0]));
  const [aquariumPanel, setAquariumPanel] = useState<"care" | "decorate">(() => new URLSearchParams(window.location.search).get("panel") === "decorate" ? "decorate" : "care");
  const [decor, setDecor] = useState<TankDecor>({ light: "aqua", plant: "kelp", toy: "hoop", bubbles: true });
  const [decorDirty, setDecorDirty] = useState(false);
  const [walletAddress, setWalletAddress] = useState<string | null>(() => savedWallet());
  const [snapshot, setSnapshot] = useState<GameSnapshot | null>(null);
  const [dataMode, setDataMode] = useState<DataMode>(() => savedDataMode());
  const [backendStatus, setBackendStatus] = useState<"demo" | "syncing" | "online" | "offline">("demo");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const autoSyncStarted = useRef(false);
  const dataRequestID = useRef(0);

  const wellness = useMemo(() => Math.round((care.food + care.water + care.joy) / 3), [care]);
  const playerName = snapshot?.player.display_name ?? "Alex";
  const pearlBalance = snapshot?.player.pearls ?? 128;
  const dailyTasks = snapshot?.daily_tasks ?? [];
  const completedTasks = dailyTasks.length ? dailyTasks.filter((task) => task.completed).length : 3;
  const dailyReward = dailyTasks.length ? dailyTasks.reduce((total, task) => total + task.reward_pearls, 0) : 12;
  const claimableTasks = dailyTasks.filter((task) => task.completed && !task.claimed).length;
  const ownedDecorationCodes = useMemo(() => new Set(snapshot?.inventory.map((item) => item.decoration.code) ?? []), [snapshot]);
  const realDataEmpty = dataMode === "real" && backendStatus === "online" && snapshot !== null && snapshot.aquarium.fish.length === 0;

  const applySnapshot = useCallback((nextSnapshot: GameSnapshot) => {
    const mappedFish = nextSnapshot.aquarium.fish.map(mapAPIFish);
    const nextFish = mappedFish.length ? mappedFish : fallbackFish;

    setSnapshot(nextSnapshot);
    setFish(nextFish);
    setSelectedFish((current) => {
      const nextSelected = nextFish.find((item) => item.id === current.id || item.name === current.name) ?? nextFish[0];
      setCare(careState(nextSelected));
      return nextSelected;
    });
    setDecor({
      light: nextSnapshot.aquarium.light_theme,
      plant: nextSnapshot.aquarium.plant_theme,
      toy: nextSnapshot.aquarium.toy_theme,
      bubbles: nextSnapshot.aquarium.bubbles_enabled,
    });
    setDecorDirty(false);
    setClaimed(nextSnapshot.daily_tasks.length > 0 && nextSnapshot.daily_tasks.every((task) => task.claimed));
  }, []);

  const applyLocalDemo = useCallback(() => {
    setSnapshot(null);
    setFish(fallbackFish);
    setSelectedFish(fallbackFish[0]);
    setCare(careState(fallbackFish[0]));
    setDecor({ light: "aqua", plant: "kelp", toy: "hoop", bubbles: true });
    setDecorDirty(false);
    setClaimed(false);
  }, []);

  const showDemo = useCallback(async (silent = false) => {
    const requestID = ++dataRequestID.current;
    setDataMode("demo");
    window.localStorage.setItem(DATA_MODE_STORAGE_KEY, "demo");
    setBackendStatus("syncing");

    try {
      const demoSnapshot = await getDemoBootstrap();
      if (requestID !== dataRequestID.current) return;
      applySnapshot(demoSnapshot);
      setBackendStatus("demo");
      if (!silent) setNotice("Demo data loaded from the Bao for Fish API.");
    } catch (error) {
      if (requestID !== dataRequestID.current) return;
      applyLocalDemo();
      setBackendStatus("offline");
      if (!silent) {
        setNotice(error instanceof Error ? `${error.message} Local demo data is active.` : "Local demo data is active.");
      }
    }
  }, [applyLocalDemo, applySnapshot]);

  const syncWallet = useCallback(async (address: string, silent = false) => {
    const requestID = ++dataRequestID.current;
    setWalletAddress(address);
    setAPIWallet(address);
    setDataMode("real");
    window.localStorage.setItem(DATA_MODE_STORAGE_KEY, "real");
    setBackendStatus("syncing");
    try {
      const result = await connectWalletSession(address, "Alex");
      if (requestID !== dataRequestID.current) return;
      applySnapshot(result.snapshot);
      setBackendStatus("online");
      if (!silent) setNotice(result.created ? "Your new aquarium is ready and synced with the backend!" : "Your data is synced with the backend.");
    } catch (error) {
      if (requestID !== dataRequestID.current) return;
      setDataMode("demo");
      window.localStorage.setItem(DATA_MODE_STORAGE_KEY, "demo");
      setBackendStatus("offline");
      setNotice(error instanceof Error ? `${error.message} Demo data is active.` : "The backend is not ready. Demo data is active.");
    }
  }, [applySnapshot]);

  const disconnectWallet = useCallback(() => {
    setAPIWallet(null);
    setWalletAddress(null);
    setNotice("Wallet disconnected. You are now in demo mode.");
    void showDemo(true);
  }, [showDemo]);

  useEffect(() => {
    if (autoSyncStarted.current) return;
    autoSyncStarted.current = true;
    const address = savedWallet();
    if (savedDataMode() === "real" && address) {
      queueMicrotask(() => void syncWallet(address, true));
    } else {
      queueMicrotask(() => void showDemo(true));
    }
  }, [showDemo, syncWallet]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(""), 2600);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  function navigate(next: Page) {
    setPage(next);
    window.history.replaceState(null, "", `#${next}`);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function switchDataMode(nextMode: DataMode) {
    if (backendStatus === "syncing" || busyAction !== null) return;
    if (nextMode === dataMode) {
      if (nextMode === "demo" && backendStatus === "offline") void showDemo();
      return;
    }
    if (nextMode === "demo") {
      void showDemo();
      return;
    }
    if (!walletAddress) {
      setNotice("Connect your wallet first to view real data.");
      return;
    }
    void syncWallet(walletAddress);
  }

  async function careForFish(type: keyof typeof care) {
    const messages = { food: `${selectedFish.name} loved that meal! +12 fullness`, water: "The water is sparkling clean! +12 cleanliness", joy: `${selectedFish.name} loved that game! +12 happiness` };
    const action = { food: "feed", water: "clean", joy: "play" } as const;

    if (dataMode === "real" && backendStatus === "online" && walletAddress) {
      try {
        setBusyAction(type);
        const updated = await careForFishAPI(selectedFish.id, action[type]);
        const mapped = mapAPIFish(updated, fish.findIndex((item) => item.id === selectedFish.id));
        setFish((items) => items.map((item) => item.id === mapped.id ? mapped : item));
        setSelectedFish(mapped);
        setCare(careState(mapped));
        const refreshed = await getBootstrap();
        applySnapshot(refreshed);
        setNotice(messages[type]);
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "Unable to update the fish care action.");
      } finally {
        setBusyAction(null);
      }
      return;
    }

    setCare((current) => ({ ...current, [type]: Math.min(100, current[type] + 12) }));
    setNotice(`${messages[type]} · Demo mode`);
  }

  function openFish(item: Fish) {
    setSelectedFish(item);
    setFishModalOpen(true);
  }

  function selectTankFish(item: Fish) {
    setSelectedFish(item);
    setCare(careState(item));
    setNotice(`${item.name} is swimming over to you!`);
  }

  function updateDecor<K extends keyof TankDecor>(key: K, value: TankDecor[K], label: string) {
    setDecor((current) => ({ ...current, [key]: value }));
    setDecorDirty(true);
    setNotice(`${label} has been placed in the aquarium.`);
  }

  async function saveDecorSettings() {
    if (dataMode === "real" && backendStatus === "online" && snapshot) {
      try {
        setBusyAction("decorate");
        await saveAquarium(snapshot.aquarium.id, {
          light_theme: decor.light,
          plant_theme: decor.plant,
          toy_theme: decor.toy,
          bubbles_enabled: decor.bubbles,
        });
        applySnapshot(await getBootstrap());
        setNotice("Aquarium design saved to the backend!");
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "Unable to save the aquarium design.");
      } finally {
        setBusyAction(null);
      }
      return;
    }

    setDecorDirty(false);
    setNotice("Aquarium design saved for this demo session.");
  }

  async function claimReward() {
    if (dataMode === "real" && backendStatus === "online" && walletAddress) {
      try {
        setBusyAction("claim");
        const result = await claimDailyRewards();
        applySnapshot(await getBootstrap());
        setNotice(`You received ${result.reward_pearls} pearls from the backend!`);
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "Unable to claim the reward.");
      } finally {
        setBusyAction(null);
      }
      return;
    }

    setClaimed(true);
    setNotice("You received 12 pearls in demo mode!");
  }

  const pageTitles: Record<Page, { eyebrow: string; title: string; description: string }> = {
    home: { eyebrow: "MONDAY, AUGUST 17", title: `Good morning, ${playerName}!`, description: "The aquarium feels wonderfully peaceful. Bao just woke up and is waiting for you." },
    aquarium: { eyebrow: "YOUR NFT AQUARIUM", title: "A little ocean in motion", description: "Choose a fish to interact, care, and create a living space in your own style." },
    collection: { eyebrow: "YOUR DIGITAL COMPANIONS", title: "NFT fish collection", description: "Every friend is a unique NFT, safely held in your wallet." },
    market: { eyebrow: "EXPLORE THE COMMUNITY", title: "Coral Market", description: "Meet new companions raised by the community and verified on-chain." },
  };

  const heading = pageTitles[page];
  const backendLabel = backendStatus === "online" ? "API synced" : backendStatus === "syncing" ? "Syncing" : backendStatus === "demo" ? "Demo API" : "Local fallback";

  useGSAP(() => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) return;

    const context = gsap.matchMedia();

    context.add("(min-width: 981px)", () => {
      gsap.utils.toArray<HTMLElement>(".gsap-media").forEach((media) => {
        gsap.fromTo(media, { scale: 0.86, opacity: 0.45 }, {
          scale: 1,
          opacity: 1,
          ease: "none",
          scrollTrigger: {
            trigger: media,
            start: "top 92%",
            end: "bottom 24%",
            scrub: 0.8,
          },
        });
      });

      const journey = appShellRef.current?.querySelector(".journey-section");
      const sticky = journey?.querySelector(".journey-sticky");
      if (journey && sticky) {
        ScrollTrigger.create({
          trigger: journey,
          start: "top 92px",
          end: "bottom bottom-=120",
          pin: sticky,
          pinSpacing: false,
        });
      }
    });

    gsap.utils.toArray<HTMLElement>(".motion-reveal").forEach((element) => {
      gsap.from(element, {
        y: 34,
        opacity: 0,
        duration: 0.9,
        ease: "power3.out",
        scrollTrigger: { trigger: element, start: "top 90%", once: true },
      });
    });

    return () => context.revert();
  }, { scope: appShellRef, dependencies: [page], revertOnUpdate: true });

  return (
    <div className={`app-shell app-shell--${page}`} ref={appShellRef}>
      <aside className={`sidebar ${mobileMenuOpen ? "sidebar--open" : ""}`}>
        <div className="brand">
          <div className="brand-mark"><span>ბ</span><i /></div>
          <div><strong>BAO</strong><span>for Fish</span></div>
          <button className="mobile-close" onClick={() => setMobileMenuOpen(false)} aria-label="Close menu"><Icon name="close" /></button>
        </div>

        <nav className="main-nav" aria-label="Main navigation">
          <span className="nav-label">YOUR SPACE</span>
          {navigation.map((item) => (
            <button key={item.id} className={page === item.id ? "active" : ""} onClick={() => navigate(item.id)}>
              <Icon name={item.icon} /><span>{item.label}</span>{item.id === "aquarium" && <i className="nav-dot" />}
            </button>
          ))}
          <span className="nav-label nav-label--second">EXPLORE</span>
          <button onClick={() => setNotice("The exploration area is coming soon!")}><Icon name="compass" /><span>Ocean Map</span></button>
        </nav>

        <div className="sidebar-card">
          <span className="sidebar-card-icon"><Icon name="sparkles" size={18} /></span>
          {realDataEmpty ? (
            <><strong>Your aquarium is ready</strong><p>No NFT fish are synced for this wallet yet.</p></>
          ) : (
            <><strong>{selectedFish.name}'s journey</strong><p>Keep caring to unlock a new form.</p><Progress value={selectedFish.bond} /><small>{selectedFish.xp.toLocaleString("en-US")} XP · Bond {selectedFish.bond}%</small></>
          )}
        </div>

        <div className="sidebar-footer">
          <button><span className="user-avatar">{playerName.slice(0, 2).toUpperCase()}</span><span><strong>{playerName}</strong><small>Ocean Keeper · Lv. {snapshot?.player.level ?? 8}</small></span><Icon name="chevron" size={16} /></button>
        </div>
      </aside>

      {mobileMenuOpen && <button className="menu-backdrop" onClick={() => setMobileMenuOpen(false)} aria-label="Close menu" />}

      <main className="main-content overflow-safe">
        <header className="topbar">
          <button className="mobile-menu" onClick={() => setMobileMenuOpen(true)} aria-label="Open menu"><Icon name="menu" /></button>
          <div className="mobile-brand">BAO <span>for Fish</span></div>
          <div className="data-mode-switch" role="group" aria-label="Choose the aquarium data source">
            <button className={dataMode === "demo" ? "active" : ""} onClick={() => switchDataMode("demo")} disabled={backendStatus === "syncing" || busyAction !== null}>Demo</button>
            <button className={dataMode === "real" ? "active" : ""} onClick={() => switchDataMode("real")} disabled={backendStatus === "syncing" || busyAction !== null}>Real data</button>
          </div>
          <div className={`network-pill backend-pill backend-pill--${backendStatus}`}><i /> {backendLabel} <span>•</span> Polygon</div>
          <button className="notification" aria-label="Notifications"><Icon name="bell" /><i /></button>
          <WalletButton address={walletAddress} syncing={backendStatus === "syncing"} onConnected={syncWallet} onDisconnected={disconnectWallet} onError={setNotice} />
        </header>

        <div className="page-content">
          {page !== "home" && <header className={`page-heading page-heading--${page}`}>
            <div><span className="eyebrow">{heading.eyebrow}</span><h1>{heading.title}</h1><p>{heading.description}</p></div>
            {page === "collection" && <button className="secondary-button"><Icon name="external" size={17} /> View on blockchain</button>}
          </header>}

          {realDataEmpty && (
            <section className="real-data-empty card">
              <span><Icon name="aquarium" size={28} /></span>
              <div><small>REAL DATA CONNECTED</small><h2>No NFT fish found</h2><p>This wallet is synced with the backend, but its aquarium is empty. Switch to Demo to explore the full experience.</p></div>
              <button className="secondary-button" onClick={() => void showDemo()}><Icon name="sparkles" size={16} /> View demo</button>
            </section>
          )}

          {page === "home" && !realDataEmpty && (
            <>
              <section className="dashboard-grid motion-reveal">
                <article className="hero-card gsap-media">
                  <img src={heroArtwork} alt="Bao swimming through a glowing coral garden" />
                  <div className="hero-shade" />
                  <div className="hero-copy">
                    <span className="live-badge"><i /> {selectedFish.name} is awake</span>
                    <h2>A little world <span className="hero-inline-image" aria-hidden="true" /> all your own.</h2>
                    <p>Care, grow, and shape a one-of-a-kind story together, secured on-chain.</p>
                    <div className="hero-actions">
                      <button className="light-button" onClick={() => navigate("aquarium")}>Enter aquarium <Icon name="arrow" size={17} /></button>
                      <button className="glass-button" onClick={() => openFish(selectedFish)}>NFT profile</button>
                    </div>
                  </div>
                  <div className="hero-fish-label"><span>Current companion</span><strong>{selectedFish.name} <small>{selectedFish.token}</small></strong></div>
                </article>

                <article className="wellness-card card">
                  <div className="card-heading"><div><span className="eyebrow">TODAY'S WELLNESS</span><h3>{selectedFish.name} is doing great</h3></div><button aria-label="Information"><Icon name="info" size={18} /></button></div>
                  <div className="wellness-score">
                    <div className="score-ring" style={{ "--score": `${wellness * 3.6}deg` } as CSSProperties}><span><strong>{wellness}</strong><small>/100</small></span></div>
                    <div><strong>Wonderful!</strong><p>You are taking excellent<br />care of {selectedFish.name}.</p></div>
                  </div>
                  <div className="wellness-list">
                    <div><span className="metric-icon metric-icon--food"><Icon name="food" size={17} /></span><span><strong>Fullness</strong><Progress value={care.food} color="#e2a65e" /></span><b>{care.food}%</b></div>
                    <div><span className="metric-icon metric-icon--water"><Icon name="drop" size={17} /></span><span><strong>Clean water</strong><Progress value={care.water} color="#58b9bc" /></span><b>{care.water}%</b></div>
                    <div><span className="metric-icon metric-icon--joy"><Icon name="heart" size={17} /></span><span><strong>Happiness</strong><Progress value={care.joy} color="#df8290" /></span><b>{care.joy}%</b></div>
                  </div>
                </article>

                <article className="daily-card card">
                  <div className="section-heading"><div><span className="eyebrow">Daily treasure</span><h2>Care daily, earn rewards</h2></div><span className="streak">5 day streak</span></div>
                  <div className="daily-reward"><span className="pearl">P</span><div><strong>{dailyReward} pearls</strong><p>Complete {completedTasks}/{dailyTasks.length || 3} tasks</p></div><button className={claimed ? "claimed" : ""} disabled={claimed || busyAction === "claim" || (backendStatus === "online" && claimableTasks === 0)} onClick={claimReward}>{busyAction === "claim" ? "Claiming..." : claimed ? "Claimed" : "Claim reward"}</button></div>
                  <div className="daily-progress"><span style={{ width: `${Math.round((completedTasks / (dailyTasks.length || 3)) * 100)}%` }} /></div>
                  <small>Refreshes in 08:42:16</small>
                </article>
              </section>

              <div className="ocean-marquee" aria-label="Core aquarium features">
                <div><span>Living companions</span><i /> <span>On-chain stories</span><i /> <span>Daily rituals</span><i /> <span>Rare evolutions</span><i /> <span>Living companions</span><i /> <span>On-chain stories</span><i /> <span>Daily rituals</span><i /> <span>Rare evolutions</span></div>
              </div>

              <section className="journey-section motion-reveal">
                <div className="section-heading journey-sticky"><div><span className="eyebrow">Grow together</span><h2>Every ritual becomes part of the story.</h2><p>Care builds trust. Trust unlocks evolution. Every milestone stays connected to your companion.</p></div><button className="text-button">View roadmap <Icon name="arrow" size={16} /></button></div>
                <div className="journey-track">
                  {[
                    { step: "01", title: "Receive an egg", copy: "Choose your first companion", done: true },
                    { step: "02", title: "Care", copy: "Build a bond every day", active: true },
                    { step: "03", title: "Evolve", copy: "Unlock a rare new form" },
                    { step: "04", title: "On-chain NFT", copy: "Own it and explore freely" },
                  ].map((item) => (
                    <div className={`journey-step ${item.active ? "active" : ""} ${item.done ? "done" : ""}`} key={item.step}>
                      <span className="step-number">{item.done ? <Icon name="check" size={17} /> : item.step}</span>
                      <div><strong>{item.title}</strong><p>{item.copy}</p></div>
                      {item.active && <span className="current-tag">IN PROGRESS</span>}
                    </div>
                  ))}
                </div>
              </section>

              <section className="lower-grid motion-reveal">
                <article className="friends-card card">
                  <div className="section-heading"><div><span className="eyebrow">YOUR COMPANIONS</span><h2>Your aquarium</h2></div><button className="text-button" onClick={() => navigate("collection")}>View all <Icon name="arrow" size={16} /></button></div>
                  <div className="fish-row">
                    {fish.slice(0, 3).map((item) => (
                      <button className="mini-fish-card" key={item.id} onClick={() => openFish(item)}>
                        <FishArtwork item={item} compact />
                        <span className={`rarity rarity--${item.rarity === "Legendary" ? "legend" : item.rarity === "Epic" ? "epic" : "rare"}`}>{item.rarity}</span>
                        <strong>{item.name} <small>{item.token}</small></strong>
                        <p>Lv. {item.level} · {item.mood}</p>
                      </button>
                    ))}
                    <button className="add-fish" onClick={() => navigate("market")}><span><Icon name="plus" /></span><strong>Add a new friend</strong><p>Explore the fish market</p></button>
                  </div>
                </article>

              </section>

              <section className="keeper-stories motion-reveal" aria-label="Stories from ocean keepers">
                <div className="story-portraits" aria-hidden="true">
                  {fish.slice(0, 3).map((item) => <span key={item.id} style={{ background: item.color }}>{item.name.slice(0, 1)}</span>)}
                </div>
                <blockquote>“The quiet five minutes I spend with {selectedFish.name} each morning have become the best part of my day.”</blockquote>
                <div><span>Alex, Ocean Keeper</span><div><button onClick={() => setNotice("Previous keeper story")} aria-label="Previous story">←</button><button onClick={() => setNotice("Next keeper story")} aria-label="Next story">→</button></div></div>
              </section>
            </>
          )}

          {page === "aquarium" && !realDataEmpty && (
            <section className="aquarium-layout">
              <AquariumWorld
                decor={decor}
                items={fish}
                selected={selectedFish}
                onSelect={selectTankFish}
                onDecorate={() => setAquariumPanel("decorate")}
              />

              <aside className="aquarium-panel card">
                <div className="panel-tabs">
                  <button className={aquariumPanel === "care" ? "active" : ""} onClick={() => setAquariumPanel("care")}><Icon name="heart" size={16} /> Fish care</button>
                  <button className={aquariumPanel === "decorate" ? "active" : ""} onClick={() => setAquariumPanel("decorate")}><Icon name="sparkles" size={16} /> Decorate</button>
                </div>

                {aquariumPanel === "care" && (
                  <div className="care-panel-content">
                    <span className="eyebrow">DAILY CARE</span><h2>What does {selectedFish.name} need?</h2><p>Every action strengthens your bond and unlocks new memories.</p>
                    <div className="care-actions">
                      <button disabled={busyAction !== null} onClick={() => careForFish("food")}><span><Icon name="food" /></span><div><strong>{busyAction === "food" ? "Feeding..." : "Feed"}</strong><small>Fullness {care.food}%</small></div><b>+5 XP</b></button>
                      <button disabled={busyAction !== null} onClick={() => careForFish("water")}><span><Icon name="drop" /></span><div><strong>{busyAction === "water" ? "Refreshing..." : "Refresh water"}</strong><small>Cleanliness {care.water}%</small></div><b>+8 XP</b></button>
                      <button disabled={busyAction !== null} onClick={() => careForFish("joy")}><span><Icon name="play" /></span><div><strong>{busyAction === "joy" ? "Playing..." : `Play with ${selectedFish.name}`}</strong><small>Happiness {care.joy}%</small></div><b>+10 XP</b></button>
                    </div>
                    <div className="bond-card"><div><span><Icon name="heart" size={18} /></span><div><small>BOND LEVEL</small><strong>{selectedFish.bond >= 70 ? "Best friend" : "New friend"}</strong></div><b>{selectedFish.bond}%</b></div><Progress value={selectedFish.bond} color="#ef8b93" /><p>Bond and XP data are synced for each NFT fish.</p></div>
                  </div>
                )}

                {aquariumPanel === "decorate" && (
                  <div className="decorate-panel">
                    <div className="decorate-heading"><div><span className="eyebrow">DECORATION STUDIO</span><h2>Make the aquarium your own</h2></div><span className="pearl-balance">◉ {pearlBalance}</span></div>
                    <p>Select an item to preview the change instantly.</p>

                    <div className="decor-group">
                      <div className="decor-group-title"><span>Lighting</span><small>3 / 3 owned</small></div>
                      <div className="decor-options decor-options--light">
                        {[
                          { id: "aqua" as const, icon: "☀", name: "Aqua Glow", meta: "Gentle" },
                          { id: "sunset" as const, icon: "◒", name: "Coral Sunset", meta: "Warm" },
                          { id: "moon" as const, icon: "☾", name: "Moonlit Tide", meta: "Shimmering" },
                        ].map((option) => (
                          <button key={option.id} disabled={snapshot !== null && !ownedDecorationCodes.has(option.id)} className={`${decor.light === option.id ? "active" : ""} ${snapshot !== null && !ownedDecorationCodes.has(option.id) ? "locked" : ""}`} onClick={() => updateDecor("light", option.id, option.name)}>
                            <span>{option.icon}</span><strong>{option.name}</strong><small>{option.meta}</small>{decor.light === option.id && <i><Icon name="check" size={10} /></i>}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="decor-group">
                      <div className="decor-group-title"><span>Aquatic plants</span><small>Unlocked</small></div>
                      <div className="decor-options">
                        {[
                          { id: "kelp" as const, icon: "🌿", name: "Kelp Forest", meta: "Common" },
                          { id: "coral" as const, icon: "🪸", name: "Peach Coral", meta: "Rare" },
                          { id: "lotus" as const, icon: "🪷", name: "Sea Lotus", meta: "Epic" },
                        ].map((option) => (
                          <button key={option.id} disabled={snapshot !== null && !ownedDecorationCodes.has(option.id)} className={`${decor.plant === option.id ? "active" : ""} ${snapshot !== null && !ownedDecorationCodes.has(option.id) ? "locked" : ""}`} onClick={() => updateDecor("plant", option.id, option.name)}>
                            <span>{option.icon}</span><strong>{option.name}</strong><small>{option.meta}</small>{decor.plant === option.id && <i><Icon name="check" size={10} /></i>}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="decor-group">
                      <div className="decor-group-title"><span>Toys</span><small>3 / 6 owned</small></div>
                      <div className="decor-options">
                        {[
                          { id: "hoop" as const, icon: "⭕", name: "Coral Hoop", meta: "+2 happiness" },
                          { id: "castle" as const, icon: "🏰", name: "Sand Castle", meta: "+3 exploration" },
                          { id: "chest" as const, icon: "🧰", name: "Pearl Chest", meta: "+2 luck" },
                        ].map((option) => (
                          <button key={option.id} disabled={snapshot !== null && !ownedDecorationCodes.has(option.id)} className={`${decor.toy === option.id ? "active" : ""} ${snapshot !== null && !ownedDecorationCodes.has(option.id) ? "locked" : ""}`} onClick={() => updateDecor("toy", option.id, option.name)}>
                            <span>{option.icon}</span><strong>{option.name}</strong><small>{option.meta}</small>{decor.toy === option.id && <i><Icon name="check" size={10} /></i>}
                          </button>
                        ))}
                      </div>
                    </div>

                    <button className="effect-switch" role="switch" aria-checked={decor.bubbles} onClick={() => updateDecor("bubbles", !decor.bubbles, decor.bubbles ? "bubble-free mode" : "bubble maker")}>
                      <span className="effect-icon">◌</span><div><strong>Bubble maker</strong><small>Animated bubbles throughout the aquarium</small></div><i className={decor.bubbles ? "on" : ""}><b /></i>
                    </button>

                    <button className="save-decor" disabled={!decorDirty || busyAction === "decorate"} onClick={saveDecorSettings}><Icon name="check" size={16} /> {busyAction === "decorate" ? "Saving to backend..." : decorDirty ? "Save aquarium design" : "Design saved"}</button>
                  </div>
                )}
              </aside>
            </section>
          )}

          {page === "collection" && !realDataEmpty && (
            <section className="collection-section">
              <div className="collection-toolbar"><div className="search-box"><Icon name="search" size={18} /><input placeholder="Search by name or NFT ID" /></div><button className="filter-button"><Icon name="filter" size={17} /> All rarities</button><div className="collection-stat"><span>{fish.length}</span> NFT · <strong>{dataMode === "real" ? "Synced" : "Demo"}</strong></div></div>
              <div className="collection-grid">
                {fish.map((item) => (
                  <button className="collection-card" key={item.id} onClick={() => openFish(item)}>
                    <FishArtwork item={item} />
                    <div className="collection-card-info"><span className="rarity">{item.rarity}</span><h3>{item.name} <small>{item.token}</small></h3><p>{item.species}<span>Lv. {item.level}</span></p><div><span><Icon name="shield" size={14} /> Verified</span><b>Polygon</b></div></div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {page === "market" && !realDataEmpty && (
            <section className="market-section">
              <div className="market-banner"><div><span className="eyebrow">SUMMER COLLECTION</span><h2>Creatures from<br />Moonlight Bay</h2><p>Only 200 companions, each with a one-of-a-kind pattern.</p><button onClick={() => setNotice("You have been added to the waitlist!")}>Explore collection <Icon name="arrow" size={17} /></button></div><span className="market-fish">🐠</span><i className="orb orb--one"/><i className="orb orb--two"/></div>
              <div className="section-heading market-title"><div><span className="eyebrow">TRENDING NOW</span><h2>Meet a new companion</h2></div><div className="market-tabs"><button className="active">Featured</button><button>Newly hatched</button><button>Best value</button></div></div>
              <div className="market-grid">
                {fish.slice().reverse().map((item, index) => (
                  <article className="market-card" key={item.id}><FishArtwork item={item} /><span className="heart-button"><Icon name="heart" size={16} /></span><div><span className="rarity">{item.rarity}</span><h3>{item.species} <small>#{901 + item.id}</small></h3><div className="seller"><span className="seller-avatar">{["L", "M", "K", "T"][index]}</span><p>Raised by <strong>@ocean{index + 1}</strong></p></div><div className="price-row"><span>Current price<strong>{(0.018 + index * 0.007).toFixed(3)} ETH</strong></span><button onClick={() => setNotice("Connect your wallet to adopt this companion.")}>Adopt</button></div></div></article>
                ))}
              </div>
            </section>
          )}
        </div>
      </main>

      {fishModalOpen && !realDataEmpty && (
        <div className="modal-layer" role="dialog" aria-modal="true" aria-label={`${selectedFish.name} profile`}>
          <button className="modal-backdrop" onClick={() => setFishModalOpen(false)} aria-label="Close" />
          <article className="fish-modal">
            <button className="modal-close" onClick={() => setFishModalOpen(false)} aria-label="Close"><Icon name="close" /></button>
            <FishArtwork item={selectedFish} />
            <div className="modal-content"><span className="rarity">{selectedFish.rarity}</span><h2>{selectedFish.name} <small>{selectedFish.token}</small></h2><p>{selectedFish.species} · Genesis Generation</p><div className="nft-proof"><Icon name="shield" size={19} /><div><strong>Verified NFT</strong><span>Polygon · {dataMode === "real" ? "Backend data" : "Demo data"}</span></div><Icon name="external" size={17} /></div><div className="trait-grid"><div><span>LEVEL</span><strong>{selectedFish.level}</strong></div><div><span>BOND</span><strong>{selectedFish.bond}%</strong></div><div><span>XP</span><strong>{selectedFish.xp}</strong></div></div><button className="modal-primary" onClick={() => { setFishModalOpen(false); navigate("aquarium"); }}>Care for {selectedFish.name} <Icon name="arrow" size={17} /></button></div>
          </article>
        </div>
      )}

      {notice && <div className="toast"><span><Icon name="check" size={16} /></span>{notice}</div>}
    </div>
  );
}
