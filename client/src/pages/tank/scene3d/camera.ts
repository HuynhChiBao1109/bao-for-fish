/**
 * The keeper's eye. The stage is a window: its edges are the edges of the
 * tank's front pane and stay there, while what is seen through it depends on
 * where the eye is. That is an off-axis (asymmetric) projection, the same
 * thing that happens when you lean left or right in front of a real tank.
 */
import { PerspectiveCamera } from "three";

import { PANE_HEIGHT } from "./contract";
import type { TankDims } from "./contract";

export type Eye = { x: number; y: number; z: number };

/** Where the eye rests: a little above the middle of the pane, well back from the glass. */
export const EYE_REST: Eye = { x: 0, y: 0.7, z: 15 };
/** How far the eye may wander from its rest when the keeper looks around. */
export const EYE_REACH = { x: 3.2, y: 1.5 };

export class WindowCamera {
  readonly camera = new PerspectiveCamera();
  readonly eye: Eye = { ...EYE_REST };
  private halfWidth = 8;
  private far = 60;

  constructor() {
    this.camera.matrixAutoUpdate = true;
  }

  setDims(dims: TankDims) {
    this.halfWidth = dims.halfWidth;
    this.far = EYE_REST.z + dims.depth + 40;
    this.apply();
  }

  setEye(x: number, y: number, z: number = EYE_REST.z) {
    this.eye.x = x;
    this.eye.y = y;
    this.eye.z = z;
    this.apply();
  }

  /** World units covered by one CSS pixel at the front pane. */
  unitsPerPixel(stageHeight: number): number {
    return PANE_HEIGHT / stageHeight;
  }

  private apply() {
    const { camera, eye } = this;
    const near = eye.z * 0.5;
    const k = near / eye.z;
    const halfHeight = PANE_HEIGHT / 2;
    camera.position.set(eye.x, eye.y, eye.z);
    camera.rotation.set(0, 0, 0);
    camera.projectionMatrix.makePerspective((-this.halfWidth - eye.x) * k, (this.halfWidth - eye.x) * k, (halfHeight - eye.y) * k, (-halfHeight - eye.y) * k, near, this.far);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.updateMatrixWorld(true);
  }
}
