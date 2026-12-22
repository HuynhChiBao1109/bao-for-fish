/**
 * Entry of /lab.html, a development page that is not part of the built app.
 * `?view=tank` (the default) shows the 3D tank, `?view=fish` the fish alone.
 */
import "../../../../design/tokens.css";

const root = document.getElementById("lab");
const params = new URLSearchParams(window.location.search);

document.body.style.cssText = "margin:0;background:#061c26;color:#ecf7f4;font:14px/1.5 'Be Vietnam Pro',system-ui,sans-serif";

if (root) {
  if (params.get("view") === "fish") void import("./fishLab").then((lab) => lab.mountFishLab(root, params));
  else void import("./tankLab").then((lab) => lab.mountTankLab(root, params));
}
