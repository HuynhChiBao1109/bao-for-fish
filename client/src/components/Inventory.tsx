import { useGameStore } from "../stores/gameStore";

export default function Inventory() {
  const {
    items,
    selectedItem,
    selectItem,
  } = useGameStore();

  const selected = items.find(
    (item) => item.id === selectedItem,
  );

  return (
    <aside className="right-panel">
      <div className="inventory-header">
        <div>
          <span className="eyebrow">
            BACKPACK
          </span>

          <h2>Inventory</h2>
        </div>

        <span className="item-count">
          {items.length} items
        </span>
      </div>

      <div className="inventory-grid">
        {items.map((item) => (
          <button
            key={item.id}
            className={`inventory-item ${
              selectedItem === item.id
                ? "selected"
                : ""
            }`}
            onClick={() =>
              selectItem(item.id)
            }
          >
            <div className="item-icon">
              {item.icon}
            </div>

            <div className="item-info">
              <strong>{item.name}</strong>

              <span>
                {item.quantity} owned
              </span>
            </div>

            {item.nft && (
              <span className="nft-badge">
                NFT
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="selected-item-card">
        <span className="eyebrow">
          SELECTED
        </span>

        <div className="selected-main">
          <span className="selected-icon">
            {selected?.icon ?? "🌱"}
          </span>

          <div>
            <strong>
              {selected?.name ?? "Cloud Seed"}
            </strong>

            <p>
              Click an empty plot to plant
              this item.
            </p>
          </div>
        </div>

        <button className="primary-button">
          Plant selected
        </button>
      </div>
    </aside>
  );
}