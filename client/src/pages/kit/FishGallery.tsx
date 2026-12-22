/**
 * Fish gallery: everything FishSprite can draw, side by side, so a change to
 * the drawing can be judged in one look. Every body shape with every tail and
 * every pattern, both finishes, every state, and the sizes the product uses,
 * on lit water (where fish live) or on a bare panel (where the worst contrast is).
 */
import { useState } from "react";

import type { DiseaseCode, FishLook } from "../../api/types";
import FishPlate from "../../fish/FishPlate";
import FishSprite from "../../fish/FishSprite";
import { Panel, Tabs } from "../../ui";
import { bodies, fins, look, patterns } from "./looks";
import styles from "./kit.module.css";

type Surface = "water" | "panel";
type Motion = "still" | "swimming";

type Column = {
  label: string;
  /** What this column changes on the body's own demo look. */
  look?: (index: number) => Partial<FishLook>;
  disease?: DiseaseCode;
  muted?: boolean;
  facing?: "left";
};

const tailColumns: Column[] = fins.map((fin) => ({ label: fin, look: () => ({ fin, pattern: "plain", shimmer: false }) }));
const patternColumns: Column[] = patterns.map((pattern) => ({ label: pattern, look: () => ({ pattern, shimmer: false }) }));
// The patterned pair skips "plain", so every pattern is seen under the sheen on some body.
const marked = (index: number) => patterns[1 + (index % (patterns.length - 1))];
const finishColumns: Column[] = [
  { label: "matte", look: () => ({ pattern: "plain", shimmer: false }) },
  { label: "shimmer", look: () => ({ pattern: "plain", shimmer: true }) },
  { label: "marked, matte", look: (index) => ({ pattern: marked(index), shimmer: false }) },
  { label: "marked, shimmer", look: (index) => ({ pattern: marked(index), shimmer: true }) },
];
const stateColumns: Column[] = [
  { label: "healthy", look: () => ({ shimmer: false }) },
  { label: "ich", look: () => ({ shimmer: false }), disease: "ich" },
  { label: "fin rot", look: () => ({ shimmer: false }), disease: "fin_rot" },
  { label: "bloat", look: () => ({ shimmer: false }), disease: "bloat" },
  { label: "muted", look: () => ({ shimmer: false }), muted: true },
  { label: "facing left", look: () => ({ shimmer: false }), facing: "left" },
];

// From the smallest fry in a list row to a profile portrait.
const widths = [40, 62, 96, 128, 240, 400];
const sizeFish = [2, 3];

type MatrixProps = {
  title: string;
  note: string;
  columns: Column[];
  surface: Surface;
  animated: boolean;
};

function Matrix({ title, note, columns, surface, animated }: MatrixProps) {
  return (
    <section className={styles.galleryBlock}>
      <h3>{title}</h3>
      <p>{note}</p>
      <div className={styles.matrixScroll}>
        <table className={styles.matrix}>
          <thead>
            <tr>
              <td />
              {columns.map((column) => (
                <th key={column.label} scope="col">
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {bodies.map((body, index) => (
              <tr key={body}>
                <th scope="row">{body}</th>
                {columns.map((column) => (
                  <td key={column.label}>
                    <div className={styles.swatch} data-surface={surface}>
                      <FishSprite look={look(index, { body, ...column.look?.(index) })} size={104} disease={column.disease} muted={column.muted} facing={column.facing} animated={animated} title={`${body}, ${column.label}`} />
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function FishGallery() {
  const [surface, setSurface] = useState<Surface>("water");
  const [motion, setMotion] = useState<Motion>("still");
  const animated = motion === "swimming";

  return (
    <Panel
      title="Fish gallery"
      lede="Every body with every tail and every pattern, both finishes and every state. Judge a change to FishSprite here."
      aside={
        <>
          <Tabs label="Surface behind the fish" value={surface} onChange={setSurface} options={[{ id: "water", label: "Lit water" }, { id: "panel", label: "Panel" }]} />
          <Tabs label="Motion" value={motion} onChange={setMotion} options={[{ id: "still", label: "Still" }, { id: "swimming", label: "Swimming" }]} />
        </>
      }
    >
      <div className={styles.gallery}>
        <Matrix title="Tails" note="The accent colour as a membrane: dense at the root, clear at the edge." columns={tailColumns} surface={surface} animated={animated} />
        <Matrix title="Finish" note="Shimmer is a band of pearl across the flank; matte has none." columns={finishColumns} surface={surface} animated={animated} />
        <Matrix title="Patterns" note="The secondary colour, lying under the same light as the body." columns={patternColumns} surface={surface} animated={animated} />
        <Matrix title="States" note="A sick fish shows it: white specks, ragged fins, a swollen belly." columns={stateColumns} surface={surface} animated={animated} />

        <section className={styles.galleryBlock}>
          <h3>Sizes</h3>
          <p>Sprite width in px, on both surfaces. Under 80 px the sprite leaves out fin rays, scales and the eye's second glint.</p>
          {(["water", "panel"] as const).map((on) => (
            <div key={on} className={styles.sizes} data-surface={on}>
              {sizeFish.map((index) => (
                <div key={index} className={styles.sizeRow}>
                  {widths.map((width) => (
                    <figure key={width}>
                      <FishSprite look={look(index)} size={width} animated={animated} />
                      <figcaption className="num">{width}</figcaption>
                    </figure>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </section>

        <section className={styles.galleryBlock}>
          <h3>Plates</h3>
          <p>The three FishPlate sizes, each with an adult, a juvenile and a fry.</p>
          <div className={styles.plates}>
            {(["sm", "md", "lg"] as const).map((size) =>
              (["adult", "juvenile", "fry"] as const).map((stage, index) => (
                <FishPlate key={`${size}-${stage}`} className={styles.galleryPlate} size={size} animated={animated} fish={{ look: look(index + 4), disease: null, stage, name: `${stage}, ${size} plate` }} />
              )),
            )}
          </div>
        </section>
      </div>
    </Panel>
  );
}
