/**
 * The swimming model. Pure numbers, no DOM: `useSwimmers` steps it once per
 * frame and writes the result to the fish elements.
 *
 * Space is the scene: 1600 × 1000 units, y down, with the water surface and the
 * sand at fixed heights. A narrow stage simply shows a narrower slice of it.
 *
 * Each fish wanders between targets inside a band of water chosen by its mood,
 * so how a fish moves says how it is doing: hungry fish hang under the
 * surface, sick fish drift near the sand, thriving fish use the whole tank.
 */
import type { Fish } from "../../api/types";

export const SCENE = { width: 1600, height: 1000, surface: 58, floor: 872 } as const;

export type Mood = "lively" | "calm" | "hungry" | "skittish" | "sick" | "critical";

export type SwimmerSpec = {
  id: number;
  /** Sprite width in scene units. */
  size: number;
  mood: Mood;
  /** Fry dart about; big fish take their time. */
  fry: boolean;
};

export type Swimmer = SwimmerSpec & {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Vertical offset of the idle bob, already included by the painter. */
  bob: number;
  /** -1 (facing left) to 1 (facing right); passes through 0 while turning. */
  flip: number;
  /** Nose up (negative) or down (positive), in degrees. */
  pitch: number;
  /** Tail-beat rate relative to the sprite's default. */
  beat: number;
};

export type Pellet = { id: number; x: number; y: number; visible: boolean; gone: boolean };

type Errand = { kind: "feed"; pellets: number[]; until: number } | { kind: "play"; path: Array<[number, number]>; until: number };

type Body = Swimmer & {
  tx: number;
  ty: number;
  /** Seconds left hovering before the next target. */
  wait: number;
  face: 1 | -1;
  phase: number;
  /** Personality: 0.86–1.16 speed multiplier and 0–1 preferred depth inside the mood's band. */
  pace: number;
  depth: number;
  errand: Errand | null;
};

type Crumb = Pellet & { owner: number; start: number; phase: number; restUntil: number };

type Profile = {
  /** Share of the water column the fish keeps to, 0 = surface, 1 = sand. */
  band: [number, number];
  speed: number;
  accel: number;
  /** Seconds hovering between trips. */
  pause: [number, number];
  /** How much of the tank's width one trip may cover. */
  roam: number;
  /** Resting nose angle in degrees. */
  nose: number;
  bob: number;
};

const PROFILE: Record<Mood, Profile> = {
  lively: { band: [0.1, 0.9], speed: 1.28, accel: 1.5, pause: [0.2, 1.3], roam: 1, nose: 0, bob: 1 },
  calm: { band: [0.2, 0.86], speed: 1, accel: 1, pause: [0.7, 2.6], roam: 0.85, nose: 0, bob: 1 },
  hungry: { band: [0, 0.13], speed: 0.82, accel: 1, pause: [0.9, 2.8], roam: 0.5, nose: -13, bob: 1.5 },
  skittish: { band: [0.5, 0.95], speed: 1.15, accel: 2.4, pause: [1.6, 4.2], roam: 0.3, nose: 0, bob: 0.6 },
  sick: { band: [0.8, 1], speed: 0.36, accel: 0.5, pause: [2.2, 5.5], roam: 0.26, nose: 7, bob: 0.5 },
  critical: { band: [0.97, 1], speed: 0.16, accel: 0.3, pause: [4, 9], roam: 0.1, nose: 15, bob: 0.25 },
};

const CRUISE = 150;
const ACCEL = 170;
const SINK = 64;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const lerp = (from: number, to: number, t: number) => from + (to - from) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);

/** A stable 0–1 number per fish and purpose, so a fish keeps its character between visits. */
export function trait(id: number, salt: number): number {
  let h = Math.imul(id | 0, 374761393) + Math.imul(salt, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** 0 = swims at the back of the tank, 1 = right behind the glass. */
export function layerOf(id: number): number {
  return trait(id, 7);
}

/** How a fish's state reads as movement. */
export function moodOf(fish: Pick<Fish, "condition" | "disease">): Mood {
  if (fish.condition === "critical") return "critical";
  if (fish.condition === "sick" || fish.disease) return "sick";
  if (fish.condition === "stressed") return "skittish";
  if (fish.condition === "hungry") return "hungry";
  return fish.condition === "thriving" ? "lively" : "calm";
}

export class SwimEngine {
  swimmers: Body[] = [];
  pellets: Crumb[] = [];

  private time = 0;
  private left = 0;
  private right: number = SCENE.width;
  private random: () => number;
  private pelletSeq = 0;
  private placed = false;

  constructor(seed = 20260601) {
    let state = seed >>> 0;
    this.random = () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** The slice of the scene the stage shows, in scene units. */
  setView(left: number, right: number) {
    this.left = Math.max(0, left);
    this.right = Math.min(SCENE.width, right);
    for (const body of this.swimmers) {
      const [minX, maxX] = this.rangeX(body);
      body.x = clamp(body.x, minX, maxX);
      body.tx = clamp(body.tx, minX, maxX);
    }
  }

  /** Match the swimmers to the fish in the tank; newcomers get a place, moods update in place. */
  sync(specs: SwimmerSpec[]) {
    const known = new Map(this.swimmers.map((body) => [body.id, body]));
    const firstFill = !this.placed && specs.length > 0;
    this.swimmers = specs.map((spec) => {
      const body = known.get(spec.id);
      if (!body) return this.spawn(spec);
      const moodChanged = body.mood !== spec.mood;
      body.size = spec.size;
      body.mood = spec.mood;
      body.fry = spec.fry;
      if (moodChanged && !body.errand) {
        body.wait = 0;
        this.pickTarget(body);
      }
      return body;
    });
    if (firstFill) {
      this.placed = true;
      this.arrange();
      for (const body of this.swimmers) {
        this.pickTarget(body);
        body.wait = this.random() * 1.6;
      }
    }
  }

  /** A still, balanced arrangement: used as the opening pose and for reduced motion. */
  arrange() {
    const order = [...this.swimmers].sort((a, b) => a.id - b.id);
    const middle = (this.left + this.right) / 2;
    order.forEach((body, index) => {
      const profile = PROFILE[body.mood];
      const [minX, maxX] = this.rangeX(body);
      const [minY, maxY] = this.rangeY(body);
      const across = (0.29 + index * 0.618034) % 1;
      body.x = lerp(minX, maxX, 0.05 + 0.9 * across);
      body.y = lerp(minY, maxY, lerp(profile.band[0], profile.band[1], body.depth));
    });
    // Ease apart any fish that ended up on top of each other.
    for (let pass = 0; pass < 14; pass += 1) {
      for (let a = 0; a < order.length; a += 1) {
        for (let b = a + 1; b < order.length; b += 1) {
          const one = order[a];
          const two = order[b];
          const reach = (one.size + two.size) * 0.4;
          const dx = two.x - one.x;
          const dy = two.y - one.y;
          if (Math.abs(dx) > reach || Math.abs(dy) > reach * 0.5) continue;
          const push = (reach - Math.abs(dx)) * 0.5 * (dx >= 0 ? 1 : -1);
          one.x -= push;
          two.x += push;
        }
      }
    }
    for (const body of order) {
      const [minX, maxX] = this.rangeX(body);
      body.x = clamp(body.x, minX, maxX);
      body.face = body.x < middle ? 1 : -1;
      body.flip = body.face;
      body.vx = 0;
      body.vy = 0;
      body.bob = 0;
      body.beat = 1;
      body.pitch = PROFILE[body.mood].nose;
      body.tx = body.x;
      body.ty = body.y;
      body.errand = null;
    }
    this.pellets = [];
  }

  /** Drop food for these fish; each swims up to eat its own pellets. */
  feed(ids: number[]) {
    const targets = this.swimmers.filter((body) => ids.includes(body.id));
    for (const body of targets) {
      const count = body.fry ? 2 : 3;
      const pellets: number[] = [];
      for (let index = 0; index < count; index += 1) {
        this.pelletSeq += 1;
        const spread = Math.min(260, 90 + body.size * 0.6);
        this.pellets.push({
          id: this.pelletSeq,
          owner: body.id,
          x: clamp(body.x + (this.random() - 0.5) * spread, this.left + 40, this.right - 40),
          y: SCENE.surface + 4,
          start: this.time + index * 0.22 + this.random() * 0.3 + (targets.length > 1 ? this.random() * 0.5 : 0),
          phase: this.random() * 6,
          restUntil: 0,
          visible: false,
          gone: false,
        });
        pellets.push(this.pelletSeq);
      }
      body.errand = { kind: "feed", pellets, until: this.time + 16 };
      body.wait = 0;
    }
  }

  /** Send a fish on a few quick passes around the ornament. */
  play(id: number, toyX: number, toyY: number) {
    const body = this.swimmers.find((entry) => entry.id === id);
    if (!body) return;
    const [minX, maxX] = this.rangeX(body);
    const [minY, maxY] = this.rangeY(body);
    const side = body.x < toyX ? -1 : 1;
    const reach = 170 + body.size * 0.25;
    const y = clamp(toyY, minY, maxY);
    const path: Array<[number, number]> = [
      [toyX + side * reach, y],
      [toyX - side * reach, y - 14],
      [toyX + side * reach * 0.9, y + 10],
      [toyX - side * reach * 0.8, y - 40],
    ].map(([px, py]) => [clamp(px, minX, maxX), clamp(py, minY, maxY)] as [number, number]);
    body.errand = { kind: "play", path, until: this.time + 12 };
    body.wait = 0;
  }

  step(dt: number) {
    this.time += dt;
    this.stepPellets(dt);
    for (const body of this.swimmers) this.stepSwimmer(body, dt);
    if (this.pellets.some((pellet) => pellet.gone)) this.pellets = this.pellets.filter((pellet) => !pellet.gone);
  }

  // ------------------------------------------------------------- internals

  private spawn(spec: SwimmerSpec): Body {
    const body: Body = {
      ...spec,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      bob: 0,
      flip: 1,
      pitch: 0,
      beat: 1,
      tx: 0,
      ty: 0,
      wait: this.random() * 2,
      face: this.random() < 0.5 ? 1 : -1,
      phase: trait(spec.id, 1) * Math.PI * 2,
      pace: 0.86 + trait(spec.id, 2) * 0.3,
      depth: trait(spec.id, 3),
      errand: null,
    };
    const [minX, maxX] = this.rangeX(body);
    const [minY, maxY] = this.rangeY(body);
    const profile = PROFILE[body.mood];
    body.x = lerp(minX, maxX, this.random());
    body.y = lerp(minY, maxY, lerp(profile.band[0], profile.band[1], body.depth));
    body.flip = body.face;
    body.tx = body.x;
    body.ty = body.y;
    return body;
  }

  private rangeX(body: SwimmerSpec): [number, number] {
    const margin = body.size * 0.42;
    const min = this.left + margin;
    const max = this.right - margin;
    return min < max ? [min, max] : [(this.left + this.right) / 2, (this.left + this.right) / 2];
  }

  private rangeY(body: SwimmerSpec): [number, number] {
    return [SCENE.surface + body.size * 0.2 + 6, SCENE.floor - body.size * 0.15];
  }

  private pickTarget(body: Body) {
    const profile = PROFILE[body.mood];
    const [minX, maxX] = this.rangeX(body);
    const [minY, maxY] = this.rangeY(body);
    const span = maxX - minX;
    let bestX = body.x;
    let bestY = body.y;
    let bestRoom = -1;
    // Try a few trips and take the one that ends farthest from where the others are heading.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const travel = span * profile.roam * (0.28 + 0.72 * this.random());
      let direction: number = this.random() < 0.64 ? body.face : -body.face;
      if (body.x + direction * travel > maxX || body.x + direction * travel < minX) direction = -direction;
      let x = clamp(body.x + direction * travel, minX, maxX);
      if (body.mood === "skittish") {
        // Nervous fish keep to the planted ends of the tank.
        const edge = span * 0.24;
        x = this.random() < (body.x < (minX + maxX) / 2 ? 0.8 : 0.2) ? minX + edge * this.random() : maxX - edge * this.random();
      }
      const level = clamp(body.depth + (this.random() - 0.5) * 0.8, 0, 1);
      let y = lerp(minY, maxY, lerp(profile.band[0], profile.band[1], level));
      // Fish travel mostly sideways; big changes of depth take a few trips.
      const climb = Math.abs(x - body.x) * 0.5 + 30;
      y = clamp(y, body.y - climb, body.y + climb);
      let room = Infinity;
      for (const other of this.swimmers) {
        if (other !== body) room = Math.min(room, Math.hypot(other.tx - x, (other.ty - y) * 1.6));
      }
      if (room > bestRoom) {
        bestRoom = room;
        bestX = x;
        bestY = y;
      }
    }
    body.tx = bestX;
    body.ty = bestY;
  }

  private stepPellets(dt: number) {
    for (const pellet of this.pellets) {
      if (pellet.gone || this.time < pellet.start) continue;
      pellet.visible = true;
      if (pellet.restUntil > 0) {
        if (this.time > pellet.restUntil) pellet.gone = true;
        continue;
      }
      pellet.y += SINK * dt;
      pellet.x += Math.sin(this.time * 2.3 + pellet.phase) * 10 * dt;
      if (pellet.y >= SCENE.floor - 8) {
        pellet.y = SCENE.floor - 8;
        pellet.restUntil = this.time + 7;
      }
    }
  }

  private stepSwimmer(body: Body, dt: number) {
    const profile = PROFILE[body.mood];
    const [minX, maxX] = this.rangeX(body);
    const [minY, maxY] = this.rangeY(body);

    let targetX = body.tx;
    let targetY = body.ty;
    let boost = 1;
    let agility = profile.accel * (body.fry ? 1.5 : 1);
    let slowRadius = 210;
    let onErrand = false;

    if (body.errand && this.time > body.errand.until) body.errand = null;

    if (body.errand?.kind === "feed") {
      const wanted = body.errand.pellets;
      const pellet = this.pellets.find((entry) => !entry.gone && wanted.includes(entry.id));
      if (!pellet) {
        body.errand = null;
        body.wait = 0.5 + this.random() * 0.8;
        this.pickTarget(body);
      } else if (pellet.visible) {
        onErrand = true;
        const dx = pellet.x - body.x;
        if (Math.abs(dx) > body.size * 0.36) body.face = dx > 0 ? 1 : -1;
        const mouthX = body.x + body.face * body.size * 0.33;
        if (Math.hypot(pellet.x - mouthX, pellet.y - body.y) < body.size * 0.12 + 20) {
          pellet.gone = true;
        } else {
          targetX = clamp(pellet.x - body.face * body.size * 0.3, minX, maxX);
          targetY = clamp(pellet.y + 16, minY, maxY);
          // Even a listless fish finds some energy for food.
          boost = Math.max(1.75, 1.1 / profile.speed);
          agility = Math.max(agility, 2.4);
          slowRadius = 50;
        }
      }
    } else if (body.errand?.kind === "play") {
      const path = body.errand.path;
      if (path.length === 0) {
        body.errand = null;
        body.wait = 0.4;
        this.pickTarget(body);
      } else {
        onErrand = true;
        [targetX, targetY] = path[0];
        if (Math.hypot(targetX - body.x, targetY - body.y) < 46) path.shift();
        boost = Math.max(1.6, 1 / profile.speed);
        agility = Math.max(agility, 2.2);
        slowRadius = 70;
      }
    }

    if (!onErrand && body.wait > 0) {
      body.wait -= dt;
      if (body.wait <= 0) this.pickTarget(body);
    }

    const dx = targetX - body.x;
    const dy = targetY - body.y;
    const distance = Math.hypot(dx, dy);
    const cruise = CRUISE * profile.speed * body.pace * (body.fry ? 1.12 : body.size > 300 ? 0.86 : 1) * boost;
    const hovering = !onErrand && body.wait > 0;
    // Ease out: slow down inside the last stretch, but never crawl.
    const wanted = hovering || distance < 1 ? 0 : cruise * Math.max(0.14, smooth(Math.min(1, distance / slowRadius)));
    const wantX = distance > 0 ? (dx / distance) * wanted : 0;
    const wantY = distance > 0 ? (dy / distance) * wanted : 0;

    // Ease in: velocity changes are limited, so starts and turns take a moment.
    const limit = ACCEL * agility * dt * (hovering ? 0.7 : 1);
    const dvx = wantX - body.vx;
    const dvy = wantY - body.vy;
    const change = Math.hypot(dvx, dvy);
    const share = change > limit ? limit / change : 1;
    body.vx += dvx * share;
    body.vy += dvy * share;

    body.x += body.vx * dt;
    body.y += body.vy * dt;
    if (body.x < minX || body.x > maxX) {
      body.x = clamp(body.x, minX, maxX);
      body.vx = 0;
    }
    if (body.y < minY || body.y > maxY) {
      body.y = clamp(body.y, minY, maxY);
      body.vy = 0;
    }

    if (!onErrand && body.wait <= 0 && distance < 26) {
      body.wait = lerp(profile.pause[0], profile.pause[1], this.random());
    }

    const speed = Math.hypot(body.vx, body.vy);
    if (!(body.errand?.kind === "feed" && onErrand) && Math.abs(body.vx) > 16) body.face = body.vx > 0 ? 1 : -1;
    body.flip += (body.face - body.flip) * Math.min(1, dt * 8.5);

    const idle = 1 - Math.min(1, speed / 46);
    const travelPitch = clamp(Math.atan2(body.vy, Math.abs(body.vx) + 34) * 57.3 * 0.85, -22, 22);
    const pitch = lerp(travelPitch, profile.nose, idle);
    body.pitch += (pitch - body.pitch) * Math.min(1, dt * 4);

    body.bob = Math.sin(this.time * (0.9 + body.pace * 0.55) + body.phase) * (2.5 + idle * 5) * profile.bob;
    const beat = clamp(0.5 + (speed / CRUISE) * 0.95 + (change > limit ? 0.35 : 0), 0.5, 2.6);
    body.beat += (beat - body.beat) * Math.min(1, dt * 5);
  }
}
