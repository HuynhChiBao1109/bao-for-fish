# Bao for Fish client

React 19 + TypeScript + Vite. Plain CSS with design tokens and CSS Modules, no UI framework.

## Run

```powershell
npm install
npm run dev                    # http://localhost:4000; needs the API on http://localhost:4001 (see ../server)
npm run lint
npm run build
```

Environment (`.env`, all optional): `VITE_API_URL` (default `http://localhost:4001/api/v1`).
Chain settings (network, contract address) come from the server's `GET /chain/config`, not from the client build.

Open `/kit` for the design kit: every shared component on one page, no server needed.

## Structure

| Path | What lives there |
| --- | --- |
| `src/api/types.ts` | The API contract: every JSON shape. The server implements exactly this. |
| `src/api/client.ts` | One typed function per endpoint. |
| `src/state/store.ts` | The game store: session, snapshot, `act()` for keeper actions, toasts. |
| `src/state/useResource.ts` | `useResource` for page data that refetches when the snapshot changes; `useNow` for countdowns. |
| `src/chain/wallet.ts` | Everything that touches the browser wallet (connect, sign in, switch network, mint). |
| `src/design/` | `tokens.css` (colour, type, space, radius) and `base.css` (reset, fonts). |
| `src/ui/` | Primitives: Button, ButtonLink, IconButton, Panel, Meter, RangeGauge, Tag, Pearls, Tabs, Dialog, Field, TextInput, Select, EmptyState, InlineError, Loading, Skeleton, Stat. |
| `src/fish/` | FishSprite (the one fish renderer), EggSprite, FishPlate, FishTile, FishRow, FishPickerDialog, ItemIcon, tags, labels, `useCare`. |
| `src/shell/` | AppShell (navigation rail, water vitals strip, wallet button, toasts) and PageHeader. |
| `src/pages/<name>/` | One folder per page with its own `*.module.css`. |

## How data flows

1. `AppShell` boots the store: loads the catalog and chain config, then restores the session from the saved token or creates a guest keeper.
2. `snapshot` holds the keeper's whole world (player, tank, fish, eggs, inventory, daily tasks, agenda).
3. Every mutation endpoint returns `{ snapshot, outcome }`. Pages call `act(key, () => api.something())`; the store applies the new snapshot, shows `outcome.message` as a toast, and reports errors. Pages never patch state by hand.
4. Lists that are not in the snapshot (market listings, journal, water readings, shop, achievements, stats) load through `useResource`, which refetches after each mutation.

## Design rules

The idea: a dim room with one lit tank. Chrome is matte deep-water teal; the only luminous surface is water (the tank and the small fish plates).

- Use tokens from `design/tokens.css`. No new colours, no shadows, no gradients outside water.
- Colour is information: `--tide` interactive or informational, `--seagrass` good, `--lamp` caution and pearls, `--coral` danger. The main action in a view is a `primary` (foam-white) button; there is at most one per view.
- Type: Unbounded for headings and key figures, Be Vietnam Pro for everything else. Numbers that line up or change in place get the `num` class.
- Radius follows size: `--r-control` for controls, `--r-panel` for panels, `--r-stage` for the tank.
- Motion answers an action (a dialog opening, a meter filling). Nothing outside the tank moves by itself; inside it, the fish swim and the water breathes (bubbles, light, plants). `prefers-reduced-motion` stills all of it.
- An action that goes somewhere is a link, not a button: use `ButtonLink` (`to` for a page, `href` for another site) so it can be opened in a new tab.
- A form inside a `Dialog` marks its first field with `autoFocusInDialog`. A page that needs a different `FishPlate` size sets `--plate-height` / `--plate-width` on its own class.
- Every fish is drawn by `FishSprite` from `fish.look`. Do not draw fish any other way.
- Copy: sentence case, plain verbs, the keeper's vocabulary ("Change water", "Quarantine", "Hatchery"). A button says what it does and the toast repeats the same verb. Errors say what happened and how to fix it. Empty screens say what belongs there and offer the next step. No all-caps labels, no eyebrow labels above headings, no emoji.
- Every page must work from 360 px wide, keep visible keyboard focus, and handle loading, empty and error states.
