import { useEffect, useState } from "react";

import GameCanvas from "./game/GameCanvas";
import Inventory from "./components/Inventory";
import WalletButton from "./components/WalletButton";
import { useGameStore } from "./stores/gameStore";

export default function App() {
  const [inventoryOpen, setInventoryOpen] = useState(true);

  const {
    coins,
    energy,
    maxEnergy,
    gardenLevel,
    addCoins,
    restoreEnergy,
  } = useGameStore();

  useEffect(() => {
    const timer = window.setInterval(() => {
      restoreEnergy(1);
    }, 3000);

    return () => window.clearInterval(timer);
  }, [restoreEnergy]);

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">☁️</div>

          <div>
            <div className="brand-name">Sky Garden NFT</div>

            <div className="brand-subtitle">
              Build your island. Grow your garden.
            </div>
          </div>
        </div>

        <div className="resources">
          <div className="resource-pill">
            🪙 {coins.toLocaleString()}
          </div>

          <div className="resource-pill">
            ⚡ {energy}/{maxEnergy}
          </div>

          <div className="resource-pill level-pill">
            LVL {gardenLevel}
          </div>
        </div>

        <div className="top-actions">
          <button
            className="icon-button"
            title="Notifications"
          >
            🔔
          </button>

          <WalletButton />
        </div>
      </header>

      <section className="game-layout">
        <aside className="left-panel">
          <div className="panel-card profile-card">
            <div className="avatar">
              🌱
            </div>

            <div>
              <strong>Cloud Farmer</strong>
              <span>Sky Island #1024</span>
            </div>
          </div>

          <div className="panel-card quest-card">
            <div className="card-title-row">
              <span>Daily Quest</span>

              <span className="quest-reward">
                +120 🪙
              </span>
            </div>

            <strong>Harvest 3 plants</strong>

            <div className="progress">
              <span style={{ width: "66%" }} />
            </div>

            <small>2 / 3 completed</small>
          </div>

          <div className="panel-card weather-card">
            <div className="weather-icon">
              ☀️
            </div>

            <div>
              <strong>Sunny Sky</strong>

              <span>
                Perfect farming weather
              </span>
            </div>
          </div>
        </aside>

        <section className="game-area">
          <div className="game-toolbar">
            <div>
              <span className="eyebrow">
                YOUR ISLAND
              </span>

              <h1>
                Sky Garden <span>✦</span>
              </h1>
            </div>

            <div className="toolbar-actions">
              <button
                onClick={() => addCoins(25)}
                className="soft-button"
              >
                ✨ Collect bonus
              </button>

              <button
                onClick={() =>
                  setInventoryOpen((value) => !value)
                }
                className="soft-button"
              >
                🎒 {inventoryOpen ? "Hide" : "Show"} inventory
              </button>
            </div>
          </div>

          <div className="game-frame">
            <GameCanvas />
          </div>

          <div className="bottom-hint">
            <span>
              🖱️ Click plants to harvest
            </span>

            <span>
              🌱 Empty plots can be planted from inventory
            </span>

            <span>
              ☁️ Island NFT: <b>#1024</b>
            </span>
          </div>
        </section>

        {inventoryOpen && <Inventory />}
      </section>
    </main>
  );
}