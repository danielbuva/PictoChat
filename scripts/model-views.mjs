// Renders fixed views using the dev-only scene hook in the running Vite server.
// node scripts/model-views.mjs http://localhost:5199 out/dir [models] [--views innerTop,outerBottom]
import { chromium, webkit } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

// Directions from the console's centre (front = +Z, up = +Y).
const OPEN = { plan: [0, 1, 0.04], front: [0, 0.85, 1], hinge: [0, 0.2, 1], left: [-1, 0.3, 0.15], right: [1, 0.3, 0.15], rear: [0, 0.35, -1] };
const CLOSED = { top: [0, 1, 0.12], frontEdge: [0, 0.18, 1], rearEdge: [0, 0.18, -1], leftEdge: [-1, 0.18, 0], rightEdge: [1, 0.18, 0] };
const legacy = (directions, open) => Object.entries(directions).map(([name, direction]) => [name, { direction, open, legacy: true }]);
const VIEWS = Object.fromEntries([
  ...legacy(OPEN, true),
  ...legacy(CLOSED, false),
  ["innerTop", { open: true, face: "lid", fov: 12 }],
  ["innerBottom", { open: true, face: "base", direction: [0, 1, 0], up: [0, 0, -1], fov: 12 }],
  ["outerTop", { direction: [0, 1, 0], up: [0, 0, -1], fov: 12 }],
  ["outerBottom", { direction: [0, -1, 0], up: [0, 0, -1], fov: 12, underside: true }],
  ["profileFront", { direction: [0, 0, 1], fov: 2.5 }],
  ["profileLeft", { direction: [-1, 0, 0], fov: 2.5 }],
  ["profileRear", { direction: [0, 0, -1], fov: 2.5 }],
]);
const MODELS = ["lite", "phat", "dsi", "dsixl"];
const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  options: { models: { type: "string" }, views: { type: "string" }, browser: { type: "string", default: "chromium" }, help: { type: "boolean", short: "h" } },
  allowPositionals: true,
});
if (values.help) {
  console.log("node scripts/model-views.mjs [baseUrl] [outDir] [models] [--models list] [--views list|all] [--browser chromium|webkit]");
  console.log("Models:", MODELS.join(","));
  console.log("Views:", Object.keys(VIEWS).join(","));
  process.exit(0);
}
if (positionals.length > 3) throw new Error("Expected at most three positional arguments. See --help.");
const [base = "http://localhost:5199", outDir = "model-views", only] = positionals;
function select(list, choices, kind) {
  const selected = list.split(",").map((item) => item.trim());
  for (const item of selected) {
    if (!choices.includes(item)) throw new Error("Unknown " + kind + " " + JSON.stringify(item) + ". Choose from " + choices.join(", ") + ".");
  }
  return [...new Set(selected)];
}
const modelList = values.models ?? only;
const models = modelList === undefined ? MODELS : select(modelList, MODELS, "model");
const names = values.views === "all" ? Object.keys(VIEWS)
  : values.views !== undefined ? select(values.views, Object.keys(VIEWS), "view")
  : [...Object.keys(OPEN), ...Object.keys(CLOSED)];

mkdirSync(outDir, { recursive: true });
if (!["chromium", "webkit"].includes(values.browser)) throw new Error("Choose chromium or webkit for --browser.");
const browser = values.browser === "webkit" ? await webkit.launch()
  : await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 }, deviceScaleFactor: 1, reducedMotion: "reduce" });
  page.on("pageerror", (error) => console.error("pageerror:", error.message));
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("pictochat:v1", JSON.stringify({ state: { profile: { nickname: "Tester", color: 4, message: "", birthMonth: 1, birthDay: 1, configured: true }, view: "3d" }, version: 4 }));
  });
  await page.goto(new URL("?s=VIEWS", base).href);
  await page.waitForFunction(() => window.__scene?.model?.getObjectByName("Console lid") && window.__pictochat);
  await page.evaluate(() => {
    const { system } = window.__pictochat;
    if (system.power === "off") system.powerOn();
    system.launch("menu");
  });
  await page.getByRole("button", { name: "Inspect" }).click();

  for (const model of models) {
    await page.getByLabel("Console model").selectOption(model);
    const lidButton = page.getByRole("button", { name: /^(Open|Close) lid$/ });
    for (const open of [true, false]) {
      const poses = names.filter((name) => Boolean(VIEWS[name].open) === open);
      if (!poses.length) continue;
      const change = (await lidButton.textContent()) === (open ? "Open lid" : "Close lid");
      if (change) await lidButton.click();
      await page.waitForTimeout(900);
      for (const name of poses) {
        const png = await capture(page, VIEWS[name]);
        writeFileSync(join(outDir, model + "-" + name + ".png"), Buffer.from(png, "base64"));
        console.log(model + "-" + name);
      }
    }
  }
} finally {
  await browser.close();
}

async function capture(page, view) {
  return page.evaluate((view) => {
    const { model, camera, gl, scene } = window.__scene;
    const lid = model.getObjectByName("Console lid");
    const body = lid.parent;
    const angle = lid.rotation.x;
    if (view.face === "lid") lid.rotation.x = -lid.userData.maxOpenAngle;
    else if (!view.open) lid.rotation.x = 0;

    // Render with a separate camera so OrbitControls' polar and distance limits
    // cannot tilt the exact face/profile views or pull the camera out of position.
    const shot = camera.clone();
    const direction = camera.position.clone();
    if (view.face === "lid") {
      lid.updateWorldMatrix(true, true);
      direction.set(0, -1, 0).transformDirection(lid.matrixWorld);
      shot.up.set(0, 0, 1).transformDirection(lid.matrixWorld);
    } else {
      direction.set(...view.direction).normalize();
      if (view.up) shot.up.set(...view.up);
    }
    if (view.fov) shot.fov = view.fov;
    const points = [];
    model.updateWorldMatrix(true, true);
    function visit(object) {
      if (!object.visible || (view.face === "base" && object === lid)) return;
      if (object.isMesh && object.geometry) {
        const source = object.isInstancedMesh ? object : object.geometry;
        if (!source.boundingBox) source.computeBoundingBox();
        const { min, max } = source.boundingBox;
        for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
          points.push(min.clone().set(x, y, z).applyMatrix4(object.matrixWorld));
        }
      }
      object.children.forEach(visit);
    }
    visit(view.face === "lid" ? lid : view.legacy ? model : body);

    const right = shot.up.clone().cross(direction).normalize();
    const up = direction.clone().cross(right).normalize();
    const axes = view.legacy ? [direction.clone().set(1, 0, 0), direction.clone().set(0, 1, 0), direction.clone().set(0, 0, 1)] : [right, up, direction];
    const extent = axes.map((axis) => points.map((p) => p.dot(axis)));
    const mins = extent.map((values) => Math.min(...values));
    const maxs = extent.map((values) => Math.max(...values));
    const centre = direction.clone().set(0, 0, 0);
    axes.forEach((axis, i) => centre.addScaledVector(axis, (mins[i] + maxs[i]) / 2));

    const tangent = Math.tan(shot.fov * Math.PI / 360);
    let distance;
    if (view.legacy) {
      distance = Math.hypot(...maxs.map((max, i) => max - mins[i])) / 2 / Math.sin(shot.fov * Math.PI / 360) * 1.02;
    } else {
      distance = Math.max(...points.map((p) => {
        const offset = p.clone().sub(centre);
        const fit = Math.max(Math.abs(offset.dot(right)) / shot.aspect, Math.abs(offset.dot(up))) / tangent;
        return offset.dot(direction) + Math.max(fit * 1.08, shot.near);
      }));
    }
    shot.position.copy(centre).addScaledVector(direction, distance);
    shot.far = Math.max(shot.far, distance + 40);
    shot.lookAt(centre);
    shot.updateProjectionMatrix();

    const ground = view.underside ? ["Console table", "Console ground contact", "Console ground shadow"]
      .map((name) => scene.getObjectByName(name)).filter(Boolean) : [];
    const visibility = ground.map((object) => object.visible);
    const fill = view.underside ? scene.children.find((object) => object.isDirectionalLight)?.clone() : null;
    try {
      ground.forEach((object) => { object.visible = false; });
      if (fill) {
        fill.position.set(-4, -10, 5);
        fill.intensity = 1.8;
        fill.castShadow = false;
        scene.add(fill);
      }
      gl.render(scene, shot);
      // Read the canvas directly so the HTML HUD never enters the PNG. Trim
      // surplus background in views with an especially wide or tall silhouette.
      const canvas = gl.domElement;
      if (view.legacy) return canvas.toDataURL("image/png").split(",")[1];
      const projected = points.map((p) => p.project(shot));
      const xs = projected.map((p) => (p.x + 1) * canvas.width / 2);
      const ys = projected.map((p) => (1 - p.y) * canvas.height / 2);
      const padding = Math.round(canvas.width * 0.036);
      const left = Math.max(0, Math.floor(Math.min(...xs)) - padding);
      const top = Math.max(0, Math.floor(Math.min(...ys)) - padding);
      const width = Math.min(canvas.width, Math.ceil(Math.max(...xs)) + padding) - left;
      const height = Math.min(canvas.height, Math.ceil(Math.max(...ys)) + padding) - top;
      const cropped = document.createElement("canvas");
      cropped.width = width;
      cropped.height = height;
      cropped.getContext("2d").drawImage(canvas, left, top, width, height, 0, 0, width, height);
      return cropped.toDataURL("image/png").split(",")[1];
    } finally {
      fill?.removeFromParent();
      lid.rotation.x = angle;
      ground.forEach((object, i) => { object.visible = visibility[i]; });
    }
  }, view);
}
