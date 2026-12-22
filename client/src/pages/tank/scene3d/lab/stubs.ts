/**
 * Plain stand-ins for the fish and the scenery: a blob with a tail, and an
 * empty box of water. The lab can swap them in (`?fish=stub`, `?env=stub`) to
 * look at one part of the tank without the other.
 */
import { BoxGeometry, Color, ConeGeometry, DoubleSide, Group, Mesh, MeshStandardMaterial, PlaneGeometry, SphereGeometry } from "three";

import { floorHeight, PANE_HEIGHT, SURFACE_Y } from "../contract";
import type { Environment, EnvironmentOptions, FishActor, FishActorOptions, TankDims } from "../contract";

export function createStubFish({ look }: FishActorOptions): FishActor {
  const object = new Group();
  const bodyGeometry = new SphereGeometry(1, 24, 16);
  const bodyMaterial = new MeshStandardMaterial({ color: look.primary, roughness: 0.45 });
  const body = new Mesh(bodyGeometry, bodyMaterial);
  body.scale.set(0.24, 0.1, 0.055);
  body.position.x = 0.1;
  const tailGeometry = new ConeGeometry(0.11, 0.2, 3);
  const tailMaterial = new MeshStandardMaterial({ color: look.accent, roughness: 0.6, side: DoubleSide });
  const tail = new Mesh(tailGeometry, tailMaterial);
  tail.rotation.z = -Math.PI / 2;
  tail.scale.z = 0.12;
  tail.position.x = -0.22;
  object.add(body, tail);
  let phase = 0;
  return {
    object,
    extent: { length: 0.66, height: 0.22, thickness: 0.11 },
    update({ dt, beat }) {
      phase += dt * beat * 7;
      tail.rotation.y = Math.sin(phase) * 0.5;
    },
    setDisease() {},
    dispose() {
      bodyGeometry.dispose();
      bodyMaterial.dispose();
      tailGeometry.dispose();
      tailMaterial.dispose();
    },
  };
}

export function createStubEnvironment({ dims: firstDims }: EnvironmentOptions): Environment {
  const object = new Group();
  let dims: TankDims = firstDims;
  const wallMaterial = new MeshStandardMaterial({ color: new Color("#0b5266"), roughness: 1, side: DoubleSide });
  const sandMaterial = new MeshStandardMaterial({ color: new Color("#d9cfae"), roughness: 1 });
  const surfaceMaterial = new MeshStandardMaterial({ color: new Color("#7fd9d2"), roughness: 0.2, side: DoubleSide });
  const postMaterial = new MeshStandardMaterial({ color: new Color("#ffc861"), roughness: 0.6 });
  let meshes: Mesh[] = [];

  const build = () => {
    for (const mesh of meshes) {
      object.remove(mesh);
      mesh.geometry.dispose();
    }
    const { halfWidth, depth } = dims;
    const back = new Mesh(new PlaneGeometry(halfWidth * 2, PANE_HEIGHT), wallMaterial);
    back.position.set(0, 0, -depth);
    const left = new Mesh(new PlaneGeometry(depth, PANE_HEIGHT), wallMaterial);
    left.rotation.y = Math.PI / 2;
    left.position.set(-halfWidth, 0, -depth / 2);
    const right = left.clone();
    right.position.x = halfWidth;
    const surface = new Mesh(new PlaneGeometry(halfWidth * 2, depth), surfaceMaterial);
    surface.rotation.x = Math.PI / 2;
    surface.position.set(0, SURFACE_Y, -depth / 2);
    const sandGeometry = new PlaneGeometry(halfWidth * 2, depth, 64, 32);
    sandGeometry.rotateX(-Math.PI / 2);
    sandGeometry.translate(0, 0, -depth / 2);
    const positions = sandGeometry.getAttribute("position");
    for (let index = 0; index < positions.count; index += 1) positions.setY(index, floorHeight(positions.getX(index), positions.getZ(index), dims));
    sandGeometry.computeVertexNormals();
    const sand = new Mesh(sandGeometry, sandMaterial);
    // A post where the ornament stands, so play sessions have something to aim at.
    const spot = toySpot();
    const post = new Mesh(new BoxGeometry(0.5, 1.6, 0.5), postMaterial);
    post.position.set(spot.x, floorHeight(spot.x, spot.z - 1, dims) + 0.8, spot.z - 1);
    meshes = [back, left, right, surface, sand, post];
    object.add(...meshes);
  };

  const toySpot = () => ({ x: Math.min(2.1, dims.halfWidth - 2.2), y: -2, z: -3.4 });
  build();

  return {
    object,
    setDims(next) {
      dims = next;
      build();
    },
    setSettings() {},
    update({ rig }) {
      wallMaterial.color.copy(rig.mid).lerp(rig.deep, 0.4);
      surfaceMaterial.color.copy(rig.top);
    },
    toySpot,
    obstacles() {
      const spot = toySpot();
      return [{ x: spot.x, z: spot.z - 1, radius: 0.4, top: floorHeight(spot.x, spot.z - 1, dims) + 1.6 }];
    },
    dispose() {
      for (const mesh of meshes) mesh.geometry.dispose();
      wallMaterial.dispose();
      sandMaterial.dispose();
      surfaceMaterial.dispose();
      postMaterial.dispose();
    },
  };
}
