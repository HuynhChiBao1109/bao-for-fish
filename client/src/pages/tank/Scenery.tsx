/**
 * The tank's scenery: sand, plants, the ornament, light and the waterline,
 * drawn as quiet silhouettes in the water's own colours.
 *
 * Everything sits on the scene's 1600 × 1000 canvas. `BackScenery` is behind
 * the fish and `FrontScenery` in front of them, which is what gives the tank
 * its depth. Plants that sway get an SVG layer of their own so the browser can
 * move them without repainting the rest.
 */
import { useId } from "react";
import type { ReactNode } from "react";

import { blade, coralTree, kelp, leaf, petal, seeded, stem } from "./sceneryPaths";
import type { Kelp, Twig } from "./sceneryPaths";
import type { PlantTheme, ToyTheme } from "./tankLogic";
import styles from "./stage.module.css";

const SCENE_BOX = "0 0 1600 1000";

function Layer({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <svg className={[styles.scene, className].filter(Boolean).join(" ")} viewBox={SCENE_BOX} preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      {children}
    </svg>
  );
}

// ------------------------------------------------------------------ Plants

const kelpBeds = {
  far: [kelp(612, 900, 310, 61), kelp(668, 902, 220, 62), kelp(1108, 898, 260, 63), kelp(1160, 900, 180, 64)],
  left: [kelp(232, 906, 620, 11), kelp(300, 902, 460, 12), kelp(360, 908, 710, 13), kelp(426, 904, 370, 14)],
  right: [kelp(1294, 902, 420, 21), kelp(1356, 906, 570, 22), kelp(1420, 902, 330, 23)],
  frontLeft: [kelp(88, 988, 800, 31), kelp(152, 996, 550, 32)],
  frontRight: [kelp(1534, 990, 510, 33)],
  tufts: [196, 268, 330, 392, 458, 1262, 1326, 1388, 1452].map((x, index) => blade(x, 904, 60 + ((index * 37) % 64), 7, 80 + index)),
};

const coralBeds = {
  far: [coralTree(624, 896, 190, 44, 3), coralTree(1112, 894, 160, 45, 3)],
  left: [coralTree(262, 902, 340, 41), coralTree(396, 904, 220, 42, 3)],
  right: [coralTree(1352, 902, 290, 43), coralTree(1228, 904, 150, 47, 3)],
  front: [coralTree(80, 990, 420, 46), coralTree(1540, 994, 300, 48, 3)],
  tubes: [
    [1432, 118],
    [1462, 176],
    [1494, 96],
  ] as Array<[number, number]>,
};

const lotusBeds = {
  leftStems: [stem(252, 904, 62, -44, 51), stem(330, 906, 62, 54, 52), stem(296, 904, 452, 12, 55)],
  rightStems: [stem(1338, 904, 62, 34, 53), stem(1412, 906, 62, 52, 54), stem(1386, 904, 548, -14, 56)],
  farStems: [stem(640, 898, 62, 26, 57), stem(1120, 898, 62, -30, 58)],
  frontStem: stem(118, 990, 62, 40, 59),
};

function KelpStalk({ plant, tone, accent }: { plant: Kelp; tone: string; accent: string }) {
  return (
    <g>
      {plant.leaves.map((d, index) => (
        <path key={d} d={d} className={index % 3 === 1 ? accent : tone} />
      ))}
      <path d={plant.stalk} className={tone} />
    </g>
  );
}

function CoralBranch({ twigs, tone }: { twigs: Twig[]; tone: string }) {
  return (
    <g className={tone}>
      {twigs.map((twig) => (
        <path key={twig.d} d={twig.d} strokeWidth={twig.w.toFixed(1)} />
      ))}
    </g>
  );
}

function Mound({ x, y, rx, ry, tone }: { x: number; y: number; rx: number; ry: number; tone: string }) {
  return (
    <g>
      <path d={`M${x - rx} ${y}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`} className={tone} />
      <path
        d={`M${x - rx * 0.62} ${y - ry * 0.5}Q${x - rx * 0.3} ${y - ry * 0.98} ${x} ${y - ry * 0.62}T${x + rx * 0.6} ${y - ry * 0.56}M${x - rx * 0.36} ${y - ry * 0.2}Q${x - rx * 0.1} ${y - ry * 0.5} ${x + rx * 0.2} ${y - ry * 0.24}`}
        className={styles.rimLine}
      />
    </g>
  );
}

/** A lily pad seen from below, resting on the waterline. */
function Pad({ x, rx, tone }: { x: number; rx: number; tone: string }) {
  return (
    <g>
      <ellipse cx={x} cy={61} rx={rx} ry={7.5} className={tone} />
      <path d={`M${x - rx * 0.86} 58Q${x} 51 ${x + rx * 0.86} 58`} className={styles.rimLine} />
    </g>
  );
}

function Bloom({ x, y, scale = 1, open = true }: { x: number; y: number; scale?: number; open?: boolean }) {
  const angles = open ? [-64, -34, 34, 64] : [-12, 12];
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      {angles.map((angle, index) => (
        <path key={angle} d={petal(open ? 17 : 15, open ? 62 : 58)} transform={`rotate(${angle})`} className={index % 3 === 0 ? styles.bloom : styles.bloomSoft} />
      ))}
      {open && <path d={petal(15, 66)} className={styles.bloom} />}
    </g>
  );
}

type PlantParts = {
  /** Hazy growth far behind everything. */
  far: ReactNode;
  /** The two main beds, each on its own layer. */
  left: ReactNode;
  right: ReactNode;
  /** Low growth drawn on the sand. */
  ground: ReactNode;
  frontLeft: ReactNode;
  frontRight: ReactNode;
  /** Soft plants sway; coral stands still. */
  sways: boolean;
};

function plantParts(theme: PlantTheme): PlantParts {
  if (theme === "coral") {
    return {
      sways: false,
      far: coralBeds.far.map((twigs, index) => <CoralBranch key={index} twigs={twigs} tone={styles.twigFar} />),
      left: coralBeds.left.map((twigs, index) => <CoralBranch key={index} twigs={twigs} tone={index === 0 ? styles.twigMid : styles.twigSoft} />),
      right: coralBeds.right.map((twigs, index) => <CoralBranch key={index} twigs={twigs} tone={index === 0 ? styles.twigSoft : styles.twigMid} />),
      ground: (
        <>
          <Mound x={176} y={906} rx={78} ry={58} tone={styles.plantMid} />
          <Mound x={1278} y={908} rx={62} ry={42} tone={styles.plantSoft} />
          <g className={styles.plantMid}>
            {coralBeds.tubes.map(([x, height]) => (
              <rect key={x} x={x - 13} y={906 - height} width={26} height={height + 8} rx={13} />
            ))}
          </g>
        </>
      ),
      frontLeft: <CoralBranch twigs={coralBeds.front[0]} tone={styles.twigNear} />,
      frontRight: (
        <>
          <CoralBranch twigs={coralBeds.front[1]} tone={styles.twigNear} />
          <Mound x={1440} y={1000} rx={120} ry={60} tone={styles.plantNear} />
        </>
      ),
    };
  }

  if (theme === "lotus") {
    return {
      sways: true,
      far: (
        <>
          <g className={styles.stemFar}>
            {lotusBeds.farStems.map((d) => (
              <path key={d} d={d} />
            ))}
          </g>
          <Pad x={666} rx={60} tone={styles.plantFar} />
          <Pad x={1090} rx={56} tone={styles.plantFar} />
        </>
      ),
      left: (
        <>
          <g className={styles.stemMid}>
            {lotusBeds.leftStems.map((d) => (
              <path key={d} d={d} />
            ))}
          </g>
          <Bloom x={308} y={456} />
          <Pad x={208} rx={80} tone={styles.plantMid} />
          <Pad x={384} rx={92} tone={styles.plantMid} />
        </>
      ),
      right: (
        <>
          <g className={styles.stemMid}>
            {lotusBeds.rightStems.map((d) => (
              <path key={d} d={d} />
            ))}
          </g>
          <Bloom x={1372} y={552} scale={0.86} open={false} />
          <Pad x={1372} rx={86} tone={styles.plantMid} />
          <Pad x={1464} rx={70} tone={styles.plantMid} />
        </>
      ),
      ground: (
        <>
          <g className={styles.plantMid}>
            <path d={leaf(150, 46)} transform="translate(262 906) rotate(-148)" />
            <path d={leaf(132, 42)} transform="translate(318 908) rotate(-38)" />
            <path d={leaf(120, 38)} transform="translate(1352 908) rotate(-152)" />
            <path d={leaf(140, 44)} transform="translate(1398 908) rotate(-30)" />
          </g>
          <g className={styles.plantSoft}>
            <path d={leaf(110, 36)} transform="translate(286 908) rotate(-96)" />
            <path d={leaf(96, 32)} transform="translate(1374 910) rotate(-88)" />
          </g>
        </>
      ),
      frontLeft: (
        <>
          <g className={styles.stemNear}>
            <path d={lotusBeds.frontStem} />
          </g>
          <Pad x={158} rx={104} tone={styles.plantNear} />
          <g className={styles.plantNear}>
            <path d={leaf(210, 62)} transform="translate(96 996) rotate(-62)" />
            <path d={leaf(170, 54)} transform="translate(140 1000) rotate(-18)" />
          </g>
        </>
      ),
      frontRight: (
        <g className={styles.plantNear}>
          <path d={leaf(190, 58)} transform="translate(1520 1000) rotate(-128)" />
        </g>
      ),
    };
  }

  return {
    sways: true,
    far: kelpBeds.far.map((plant, index) => <KelpStalk key={index} plant={plant} tone={styles.plantFar} accent={styles.plantFar} />),
    left: kelpBeds.left.map((plant, index) => <KelpStalk key={index} plant={plant} tone={styles.plantMid} accent={styles.plantSoft} />),
    right: kelpBeds.right.map((plant, index) => <KelpStalk key={index} plant={plant} tone={styles.plantMid} accent={styles.plantSoft} />),
    ground: (
      <g className={styles.plantSoft}>
        {kelpBeds.tufts.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
    ),
    frontLeft: kelpBeds.frontLeft.map((plant, index) => <KelpStalk key={index} plant={plant} tone={styles.plantNear} accent={styles.plantNear} />),
    frontRight: kelpBeds.frontRight.map((plant, index) => <KelpStalk key={index} plant={plant} tone={styles.plantNear} accent={styles.plantNear} />),
  };
}

// ---------------------------------------------------------------- Ornament

const CASTLE =
  "M880 912L880 640L872 640L914 548L956 640L948 640L948 722L970 722L970 742L992 742L992 722L1014 722L1014 742L1036 742L1036 722L1058 722L1058 742L1080 742L1080 560L1070 560L1120 452L1170 560L1160 560L1160 912Z" +
  "M990 912L990 836A24 24 0 0 1 1038 836L1038 912Z" +
  "M904 704L904 686A10 10 0 0 1 924 686L924 704Z" +
  "M1110 646L1110 626A10 10 0 0 1 1130 626L1130 646Z" +
  "M1110 760L1110 742A10 10 0 0 1 1130 742L1130 760Z";

function Ornament({ theme }: { theme: ToyTheme }) {
  if (theme === "castle") {
    return (
      <g>
        <path d="M1120 452L1120 408" className={styles.rimLine} />
        <path d="M1120 408L1158 420L1120 434Z" className={styles.toyAccent} />
        <path d={CASTLE} fillRule="evenodd" className={styles.toy} />
        <path d="M886 644L886 900M1086 564L1086 900M954 726L954 900" className={styles.rimLine} />
        <path d="M878 638L914 560M1076 558L1120 464" className={styles.rimLine} />
        <ellipse cx={1020} cy={912} rx={190} ry={15} className={styles.sandBack} />
      </g>
    );
  }

  if (theme === "chest") {
    return (
      <g>
        <g transform="rotate(-27 930 818)">
          <path d="M930 818L930 794Q930 764 962 764L1068 764Q1100 764 1100 794L1100 818Z" className={styles.toy} />
          <path d="M938 794Q938 772 962 772L1068 772" className={styles.rimLine} />
        </g>
        <g className={styles.pearl}>
          <circle cx={986} cy={814} r={12} />
          <circle cx={1016} cy={808} r={14} />
          <circle cx={1047} cy={813} r={11} />
          <circle cx={1071} cy={810} r={9} />
        </g>
        <g className={styles.pearlGlint}>
          <circle cx={1011} cy={803} r={3.6} />
          <circle cx={982} cy={810} r={3} />
          <circle cx={1044} cy={809} r={2.8} />
        </g>
        <rect x={926} y={816} width={178} height={94} rx={9} className={styles.toy} />
        <path d="M958 816L958 906M1072 816L1072 906M932 826L1098 826" className={styles.rimLine} />
        <rect x={1003} y={814} width={24} height={30} rx={5} className={styles.toyAccent} />
        <ellipse cx={1015} cy={912} rx={132} ry={13} className={styles.sandBack} />
      </g>
    );
  }

  return (
    <g>
      <path d="M1010 842L1010 908" className={styles.hoopPost} />
      <ellipse cx={1010} cy={702} rx={54} ry={140} className={styles.hoop} />
      <path d="M966 640A54 140 0 0 0 964 764" className={styles.hoopGlint} />
      <ellipse cx={1010} cy={910} rx={64} ry={11} className={styles.sandBack} />
    </g>
  );
}

// ------------------------------------------------------------------ Layers

type SceneryProps = {
  plants: PlantTheme;
  toy: ToyTheme;
  /** Draw the air stone the bubble column rises from. */
  airStone: boolean;
};

/** Everything behind the fish: far plants, the sand bed, the ornament and the main plants. */
export function BackScenery({ plants, toy, airStone }: SceneryProps) {
  const id = useId().replace(/:/g, "");
  const parts = plantParts(plants);
  return (
    <>
      <Layer>
        <path d="M0 884C150 858 330 852 520 868S900 902 1100 880S1440 850 1600 872L1600 1000L0 1000Z" className={styles.sandFar} />
        {parts.far}
      </Layer>
      <Layer className={parts.sways ? styles.swayLeft : undefined}>{parts.left}</Layer>
      <Layer className={parts.sways ? styles.swayRight : undefined}>{parts.right}</Layer>
      <Layer>
        <defs>
          <radialGradient id={`${id}-pool`} cx="50%" cy="50%" r="50%">
            <stop offset="0" stopColor="var(--ray)" stopOpacity="0.46" />
            <stop offset="1" stopColor="var(--ray)" stopOpacity="0" />
          </radialGradient>
        </defs>
        <path d="M0 898C180 872 380 878 600 890S980 912 1180 894S1460 872 1600 890L1600 1000L0 1000Z" className={styles.sandBack} />
        <ellipse cx={780} cy={936} rx={640} ry={64} fill={`url(#${id}-pool)`} className={styles.lit} />
        <path d="M420 922Q520 912 640 922M880 936Q1010 924 1150 934M210 944Q300 936 400 944M1260 926Q1340 918 1430 926" className={styles.ripple} />
        {parts.ground}
        <Ornament theme={toy} />
        {airStone && (
          <g>
            <ellipse cx={560} cy={900} rx={34} ry={13} className={styles.toy} />
            <path d="M534 896Q560 886 586 896" className={styles.rimLine} />
          </g>
        )}
      </Layer>
    </>
  );
}

/** Everything in front of the fish: the near plants, the front of the hoop and the sand lip. */
export function FrontScenery({ plants, toy }: Pick<SceneryProps, "plants" | "toy">) {
  const parts = plantParts(plants);
  return (
    <>
      {toy === "hoop" && (
        <Layer>
          <path d="M1010 562A54 140 0 0 1 1010 842" className={styles.hoop} />
          <path d="M1054 646A54 140 0 0 1 1056 758" className={styles.hoopShade} />
        </Layer>
      )}
      <Layer className={[styles.nearLayer, parts.sways && styles.swayLeft].filter(Boolean).join(" ")}>{parts.frontLeft}</Layer>
      <Layer className={[styles.nearLayer, parts.sways && styles.swayRight].filter(Boolean).join(" ")}>{parts.frontRight}</Layer>
      <Layer>
        <path d="M0 962C220 938 470 972 760 958S1300 934 1600 956L1600 1000L0 1000Z" className={styles.sandFront} />
        <g className={styles.pebble}>
          <ellipse cx={486} cy={970} rx={20} ry={8} />
          <ellipse cx={520} cy={976} rx={11} ry={5} />
          <ellipse cx={1190} cy={964} rx={24} ry={9} />
          <ellipse cx={1232} cy={972} rx={12} ry={5} />
          <ellipse cx={842} cy={978} rx={14} ry={6} />
        </g>
      </Layer>
    </>
  );
}

/** Light falling into the water from above, in two layers that brighten and fade out of step. */
export function LightShafts() {
  const id = useId().replace(/:/g, "");
  const gradient = (
    <defs>
      <linearGradient id={`${id}-ray`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="var(--ray)" stopOpacity="0.6" />
        <stop offset="0.5" stopColor="var(--ray)" stopOpacity="0.2" />
        <stop offset="0.88" stopColor="var(--ray)" stopOpacity="0" />
      </linearGradient>
    </defs>
  );
  return (
    <div className={styles.shafts} aria-hidden="true">
      <Layer className={styles.shaftA}>
        {gradient}
        <g fill={`url(#${id}-ray)`}>
          <path d="M170 40L280 40L610 1000L360 1000Z" />
          <path d="M700 40L860 40L1140 1000L830 1000Z" />
          <path d="M1230 40L1330 40L1600 1000L1390 1000Z" />
        </g>
      </Layer>
      <Layer className={styles.shaftB}>
        <g fill={`url(#${id}-ray)`}>
          <path d="M470 40L530 40L790 1000L650 1000Z" />
          <path d="M1010 40L1064 40L1300 1000L1180 1000Z" />
        </g>
      </Layer>
    </div>
  );
}

/** The waterline: a strip of air, then the bright underside of the surface. */
export function Surface() {
  const id = useId().replace(/:/g, "");
  return (
    <svg className={styles.surface} viewBox="0 0 1600 160" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-glow`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--ray)" stopOpacity="0.46" />
          <stop offset="1" stopColor="var(--ray)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d="M0 58Q100 64 200 58T400 58T600 58T800 58T1000 58T1200 58T1400 58T1600 58L1600 160L0 160Z" fill={`url(#${id}-glow)`} className={styles.lit} />
      <path d="M0 0L1600 0L1600 58Q1500 52 1400 58T1200 58T1000 58T800 58T600 58T400 58T200 58T0 58Z" className={styles.air} />
      <path d="M0 58Q100 64 200 58T400 58T600 58T800 58T1000 58T1200 58T1400 58T1600 58" className={styles.waterline} />
    </svg>
  );
}

const SPECKS = (() => {
  const random = seeded(97);
  return Array.from({ length: 84 }, () => ({ x: random() * 1600, y: 70 + random() * 840, r: 1.6 + random() * 3.4, o: 0.25 + random() * 0.6 }));
})();

/** Bits hanging in dirty water. */
export function Specks() {
  return (
    <svg className={[styles.scene, styles.specks].join(" ")} viewBox={SCENE_BOX} preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      {SPECKS.map((speck, index) => (
        <circle key={index} cx={speck.x.toFixed(1)} cy={speck.y.toFixed(1)} r={speck.r.toFixed(1)} opacity={speck.o.toFixed(2)} />
      ))}
    </svg>
  );
}
