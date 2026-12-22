// Regenerates the two golden files the Go tests compare the NFT image with:
//
//   shapes-golden.json  the SHAPES table and every tailPath() of client/src/fish/shapes.ts
//   sprite-golden.json  what the client's real <FishSprite> renders, reduced to its drawing
//
// Both come from running the client's own code, so the Go port in shapes.go,
// art.go and svg.go is checked against the game and not against a second
// hand-made copy. Run it after changing client/src/fish/shapes.ts, fishArt.ts
// or FishSprite.tsx:
//
//   cd client && npm install          (once; the script uses its typescript, react and react-dom)
//   node server/internal/chain/testdata/golden.cjs
//
// then make `go test ./internal/chain/...` pass again by updating shapes.go /
// art.go / svg.go. sprite-golden.json also records a hash of the two source
// files of the sprite, so the Go tests notice a sprite that changed without
// this script having been run.
//
// `--all` writes all 320 looks to sprite-golden.json instead of the reduced set
// (every body with every fin, and every body with every pattern). Use it for a
// one-off full comparison; commit the reduced file.
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");

const clientDir = path.resolve(__dirname, "../../../../client");
const fishDir = path.join(clientDir, "src/fish");
const requireClient = createRequire(path.join(clientDir, "package.json"));
const ts = requireClient("typescript");

// Compiles one of the client's TypeScript files and runs it with the given require().
function load(file, requireModule) {
  const source = fs.readFileSync(path.join(fishDir, file), "utf8");
  const code = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", code)(requireModule, module, module.exports);
  return module.exports;
}

const shapes = load("shapes.ts", requireClient);
const art = load("fishArt.ts", (id) => (id === "./shapes" ? shapes : requireClient(id)));
const sprite = load("FishSprite.tsx", (id) => {
  if (id === "./shapes") return shapes;
  if (id === "./fishArt") return art;
  if (id.endsWith(".module.css")) return { __esModule: true, default: {} };
  return requireClient(id);
});
const { SHAPES, tailPath } = shapes;
const FishSprite = sprite.default;

const bodies = Object.keys(SHAPES);
const patterns = ["plain", "stripes", "spots", "patches", "gradient"];
const fins = ["round", "fork", "veil", "spike"];

function write(name, value) {
  fs.writeFileSync(path.join(__dirname, name), JSON.stringify(value, null, 2) + "\n");
}

// --- shapes-golden.json ------------------------------------------------------

const shapesGolden = {
  source: "client/src/fish/shapes.ts (tailPath + the inner-tail call in FishSprite.tsx), written by golden.cjs",
  shapes: {},
  tails: {},
};
for (const body of bodies) {
  const shape = SHAPES[body];
  const [tx, ty] = shape.tail;
  shapesGolden.shapes[body] = shape;
  shapesGolden.tails[body] = {};
  for (const fin of fins) {
    shapesGolden.tails[body][fin] = {
      tail: tailPath(fin, shape.tail, shape.tailScale),
      inner: tailPath(fin, [tx - 3 * shape.tailScale, ty], shape.tailScale * 0.58),
    };
  }
}
write("shapes-golden.json", shapesGolden);

// --- sprite-golden.json ------------------------------------------------------

const React = requireClient("react");
const { renderToStaticMarkup } = requireClient("react-dom/server");

// Reduces the component's markup to the picture itself, in the form svg.go
// writes it: no <svg> wrapper, no CSS hooks (style, class), no attribute-less
// <g> wrappers (they only exist for the CSS animations), self-closing
// elements, the image's own ids, numbers with at most 3 decimals. The
// gradients and the clip path in <defs> are returned apart from the drawing,
// because svg.go writes them into the card's own <defs>.
function reduce(markup) {
  let inner = markup.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
  inner = inner.replace(/ (?:style|class)="[^"]*"/g, "");
  inner = inner.replace(/<(\w+)([^>]*)><\/\1>/g, "<$1$2/>");

  // Every id of one sprite starts with the same useId() value.
  const id = /<clipPath id="([^"]*)-body">/.exec(inner)[1];
  inner = inner.split(`${id}-`).join("bf-");
  inner = inner.replace(/="(-?\d+\.\d{4,})"/g, (_, number) => `="${Number(Number(number).toFixed(3))}"`);

  const [, defs, rest] = /^<defs>(.*?)<\/defs>(.*)$/.exec(inner);
  const kept = [];
  const open = [];
  for (const part of rest.split(/(<g(?: [^>]*)?>|<\/g>)/)) {
    if (part === "<g>") {
      open.push(false);
    } else if (part.startsWith("<g ")) {
      open.push(true);
      kept.push(part);
    } else if (part === "</g>") {
      if (open.pop()) kept.push(part);
    } else {
      kept.push(part);
    }
  }
  return { defs, drawing: kept.join("") };
}

// The sprite's source files as they were when the goldens were made (line endings aside).
function sourceHash(file) {
  const source = fs.readFileSync(path.join(fishDir, file), "utf8").replace(/\r\n/g, "\n");
  return crypto.createHash("sha256").update(source).digest("hex");
}

const colours = { primary: "#ff7d68", secondary: "#fff4d6", accent: "#7fbcff" };
const looks = [];
if (process.argv.includes("--all")) {
  for (const body of bodies)
    for (const pattern of patterns)
      for (const fin of fins)
        for (const shimmer of [false, true]) looks.push({ body, pattern, fin, shimmer });
} else {
  for (const body of bodies) {
    for (const fin of fins) looks.push({ body, pattern: "plain", fin, shimmer: false });
    for (const pattern of patterns) looks.push({ body, pattern, fin: "round", shimmer: true });
  }
}

const spriteGolden = {
  source: "client/src/fish/FishSprite.tsx rendered by react-dom/server, reduced by reduce() in golden.cjs",
  sources: { "FishSprite.tsx": sourceHash("FishSprite.tsx"), "fishArt.ts": sourceHash("fishArt.ts") },
  colours,
  sprites: {},
};
for (const { body, pattern, fin, shimmer } of looks) {
  const look = { body, pattern, fin, shimmer, ...colours };
  spriteGolden.sprites[`${body}/${pattern}/${fin}/${shimmer ? "shimmer" : "matte"}`] = reduce(
    renderToStaticMarkup(React.createElement(FishSprite, { look })),
  );
}
write("sprite-golden.json", spriteGolden);

console.log(`shapes-golden.json: ${bodies.length} shapes; sprite-golden.json: ${Object.keys(spriteGolden.sprites).length} sprites`);
