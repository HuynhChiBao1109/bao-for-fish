/**
 * Whether this browser can show the 3D tank. Asked once, before the 3D code is
 * downloaded: a browser without WebGL 2, or with only a software renderer,
 * keeps the flat stage and never pays for the rest.
 */
let answer: boolean | null = null;

export function canShowDepth(): boolean {
  if (answer !== null) return answer;
  try {
    const context = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true });
    answer = context !== null;
    // Browsers keep only a few live contexts; hand the probe's back at once.
    context?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    answer = false;
  }
  return answer;
}

/** The 3D tank broke on this device: stay with the flat stage for the rest of the visit. */
export function giveUpDepth() {
  answer = false;
}
