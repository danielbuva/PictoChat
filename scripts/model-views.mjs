// Renders fixed views using the dev-only scene hook in the running Vite server.
// node scripts/model-views.mjs http://localhost:5199 out/dir [models] [--views innerTop,outerBottom]
import { setConsoleMenu } from "./scene-benchmark.mjs";
import { chromium, webkit } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

// Directions from the console's centre (front = +Z, up = +Y).
const OPEN = { plan: [0, 1, 0.04], front: [0, 0.85, 1], hinge: [0, 0.2, 1], left: [-1, 0.3, 0.15], right: [1, 0.3, 0.15], rear: [0, 0.35, -1] };
const CLOSED = { top: [0, 1, 0.12], frontEdge: [0, 0.18, 1], rearEdge: [0, 0.18, -1], leftEdge: [-1, 0.18, 0], rightEdge: [1, 0.18, 0] };
const legacy = (directions, open) => Object.entries(directions).map(([name, direction]) => [name, { direction, open, legacy: true }]);
const VIEWS = Object.fromEntries([
  ...legacy(OPEN, true),
  ...legacy(CLOSED, false),
  ["book", { open: true, book: true }],
  ["innerTop", { open: true, face: "lid", fov: 12 }],
  ["innerBottom", { open: true, face: "base", direction: [0, 1, 0], up: [0, 0, -1], fov: 12 }],
  ["outerTop", { direction: [0, 1, 0], up: [0, 0, -1], fov: 12 }],
  ["outerBottom", { direction: [0, -1, 0], up: [0, 0, -1], fov: 12, underside: true }],
  ["profileFront", { direction: [0, 0, 1], fov: 2.5 }],
  ["profileLeft", { direction: [-1, 0, 0], fov: 2.5 }],
  ["profileRear", { direction: [0, 0, -1], fov: 2.5 }],
  ["exportGlb", { exportGlb: true }],
]);
const MODELS = ["lite", "phat", "dsi", "dsixl"];
const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  options: { preset: { type: "string", default: "high" }, models: { type: "string" }, views: { type: "string" }, browser: { type: "string", default: "chromium" }, gpu: { type: "boolean" }, "freeze-clock": { type: "boolean" }, "camera-file": { type: "string" }, preview: { type: "boolean" }, help: { type: "boolean", short: "h" } },
  allowPositionals: true,
});
if (values.help) {
  console.log("node scripts/model-views.mjs [baseUrl] [outDir] [models] [--models list] [--views list|all] [--browser chromium|webkit] [--gpu] [--preset high|medium|low|auto] [--freeze-clock] [--camera-file path] [--preview]");
  console.log("--camera-file records the cameras on the first run and reuses them on subsequent runs.");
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
const cameraPath = values["camera-file"];
const replay = cameraPath && existsSync(cameraPath) ? JSON.parse(readFileSync(cameraPath, "utf8")) : null;
const cameras = {};

mkdirSync(outDir, { recursive: true });
if (!["chromium", "webkit"].includes(values.browser)) throw new Error("Choose chromium or webkit for --browser.");
if (values.gpu && values.browser !== "chromium") throw new Error("--gpu selects hardware WebGL for Chromium.");
const browser = values.browser === "webkit" ? await webkit.launch()
  : await chromium.launch({ args: values.gpu
    ? ["--enable-gpu", ...(process.platform === "darwin" ? ["--use-gl=angle", "--use-angle=metal"] : [])]
    : ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 }, deviceScaleFactor: 1, reducedMotion: "reduce" });
  page.on("pageerror", (error) => console.error("pageerror:", error.message));
  if (!["high", "medium", "low", "auto"].includes(values.preset)) throw new Error("Unknown graphics preset");
  await page.addInitScript((preset) => {
    localStorage.setItem("dualscreen:graphics", JSON.stringify({ preset, overrides: {} }));
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("dualscreen:v1", JSON.stringify({ state: { profile: { nickname: "Tester", color: 4, message: "", birthMonth: 1, birthDay: 1, configured: true }, view: "3d" }, version: 4 }));
  }, values.preset);
  await page.goto(new URL(values.preview ? "?s=VIEWS&holdPreview" : "?s=VIEWS", base).href);
  await page.waitForFunction(() => window.__scene?.model?.getObjectByName("Console lid") && window.__dualscreen, null, { timeout: 120_000 });
  await page.evaluate(({ freezeClock, gpu }) => {
    if (gpu) {
      const context = window.__scene.gl.getContext();
      const debug = context.getExtension("WEBGL_debug_renderer_info");
      const renderer = debug && context.getParameter(debug.UNMASKED_RENDERER_WEBGL);
      if (!renderer || /SwiftShader|llvmpipe|softpipe|software|lavapipe|WARP/i.test(renderer)) {
        throw new Error(`--gpu requested hardware WebGL, got ${renderer ?? "no unmasked renderer"}`);
      }
    }
    const { system } = window.__dualscreen;
    if (freezeClock) {
      system.now = () => new Date(2026, 0, 15, 12, 34, 0);
      // Keep one lighting state while posing the lid, including a steady power LED.
      system.setLid(true);
      system.setLid = () => {};
    }
    if (system.power === "off") system.powerOn();
    system.launch("menu");
  }, { freezeClock: values["freeze-clock"], gpu: values.gpu });

  for (const model of models) {
    await setConsoleMenu(page, true);
    const switching = await page.getByTestId(`console-model-${model}`).getAttribute("aria-pressed") !== "true";
    if (switching) await page.evaluate(() => { window.__previousViewLid = window.__scene.model.getObjectByName("Console lid"); });
    await page.getByTestId(`console-model-${model}`).click();
    await setConsoleMenu(page, false);
    await page.waitForFunction(({ switching, preview }) => {
      const scene = window.__scene;
      const lid = scene?.model?.getObjectByName("Console lid");
      return lid && (preview ? scene.previewRendered : scene.rendered !== false) && (!switching || lid !== window.__previousViewLid);
    }, { switching, preview: values.preview }, { timeout: 120_000 });
    if (values["freeze-clock"]) {
      await page.evaluate(() => {
        const { system } = window.__dualscreen;
        // Paint the menu after its opening transition and hold the LCD pixels,
        // including the Lite menu's pulsing selection highlight.
        system.launch("menu");
        system.frame(1, 0);
        system.activeApp.frame = () => false;
      });
      if (model === models[0]) await page.waitForTimeout(4200);
    }
    const lidButton = page.getByRole("button", { name: /^(Open|Close) lid$/ });
    for (const open of [true, false]) {
      const poses = names.filter((name) => !VIEWS[name].book && Boolean(VIEWS[name].open) === open);
      if (!poses.length) continue;
      const change = (await lidButton.textContent()) === (open ? "Open lid" : "Close lid");
      if (change) await lidButton.click();
      await page.waitForTimeout(900);
      for (const name of poses) {
        const view = VIEWS[name];
        if (view.exportGlb) {
          await exportGlb(page, model);
          console.log(model + "-" + name);
          continue;
        }
        // The original handheld's underside reference is oriented with Slot-2 at the top.
        const key = model + "-" + name;
        if (replay && !replay[key]) throw new Error("Camera file has no pose for " + key);
        const { png, pose } = await capture(page,
          model === "phat" && view.underside ? { ...view, up: [0, 0, 1] } : view, replay?.[key]);
        cameras[key] = pose;
        writeFileSync(join(outDir, key + ".png"), Buffer.from(png, "base64"));
        console.log(key);
      }
    }
    if (names.includes("book")) {
      if ((await lidButton.textContent()) === "Open lid") await lidButton.click();
      await page.getByTestId("orientation-book-right").click();
      await page.getByRole("button", { name: "Focus", exact: true }).click();
      await page.waitForFunction(() => {
        const scene = window.__scene;
        if (!scene?.controls || !scene.model?.parent) return false;
        const { camera, controls, model } = scene;
        return camera.position.y - controls.target.y > 10 && controls.getPolarAngle() < 0.025
          && Math.abs(model.parent.rotation.y - Math.PI / 2) < 0.001;
      });
      const png = await page.evaluate(() => {
        const { gl, scene, camera } = window.__scene;
        gl.render(scene, camera);
        return gl.domElement.toDataURL("image/png").split(",")[1];
      });
      writeFileSync(join(outDir, model + "-book.png"), Buffer.from(png, "base64"));
      console.log(model + "-book");
      await page.getByTestId("orientation-normal").click();
    }
  }
  if (cameraPath && !replay) writeFileSync(cameraPath, JSON.stringify(cameras, null, 2) + "\n");
} finally {
  await browser.close();
}

async function exportGlb(page, modelId) {
  const viteModule = (specifier) => "/@fs" + fileURLToPath(import.meta.resolve(specifier));
  const result = await page.evaluate(async ({ threeUrl, exporterUrl, modelId }) => {
    const [{ Box3, Group, MeshBasicMaterial, Vector3 }, { GLTFExporter }] = await Promise.all([
      import(threeUrl), import(exporterUrl),
    ]);
    const { model } = window.__scene;
    const lid = model.getObjectByName("Console lid");
    const body = lid.parent;
    const parts = { units: "cm", hingeWorld: [], lid: [], base: [] };
    const halves = { lid: new Group(), base: new Group() };
    const angle = lid.rotation.x;
    lid.rotation.x = 0;

    function omitLiteStylusTip(geometry) {
      // The seated tip is also represented by two separate indexed islands in
      // the underside molding. Keep the deeper molded pocket surrounding it.
      const position = geometry.attributes.position;
      const index = geometry.index;
      if (!index || geometry.type !== "BufferGeometry") return geometry;
      const bounds = new Box3().setFromBufferAttribute(position);
      if (bounds.max.x - bounds.min.x < 12 || bounds.max.z - bounds.min.z < 5) return geometry;
      const parents = Int32Array.from({ length: position.count }, (_, i) => i);
      function rootOf(i) {
        while (parents[i] !== i) {
          parents[i] = parents[parents[i]];
          i = parents[i];
        }
        return i;
      }
      for (let i = 0; i < index.count; i += 3) {
        const root = rootOf(index.getX(i));
        parents[rootOf(index.getX(i + 1))] = root;
        parents[rootOf(index.getX(i + 2))] = root;
      }
      const islands = new Map();
      const point = new Vector3();
      for (let i = 0; i < position.count; i++) {
        const root = rootOf(i);
        if (!islands.has(root)) islands.set(root, new Box3());
        islands.get(root).expandByPoint(point.fromBufferAttribute(position, i));
      }
      const tips = new Set();
      for (const [root, { min, max }] of islands) {
        const width = max.x - min.x;
        const depth = max.z - min.z;
        if (max.x > 6.4 && min.x > 5.35 && width > 0.65 && min.z > 3.3 && max.z < 4.23
          && depth > 0.4 && depth < 0.85 && min.y - bounds.min.y < 0.05) tips.add(root);
      }
      if (!tips.size) return geometry;
      const kept = [];
      for (let i = 0; i < index.count; i += 3) {
        if (!tips.has(rootOf(index.getX(i)))) kept.push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
      }
      return geometry.clone().setIndex(kept);
    }

    try {
      model.updateWorldMatrix(true, true);
      parts.hingeWorld = new Vector3().setFromMatrixPosition(lid.matrixWorld).toArray();
      function collect(object, half, path) {
        if (!object.visible || object.userData.control === "stylus") return;
        if (object.isMesh && object.geometry?.attributes.position) {
          const sources = Array.isArray(object.material) ? object.material : [object.material];
          const decal = sources.every((material) => material.transparent && !material.depthWrite) && object.renderOrder !== 2;
          if (!decal) {
            const mesh = object.clone(false);
            mesh.name = `${half}-${parts[half].length}`;
            const materials = sources.map((material, index) => new MeshBasicMaterial({
              name: `${mesh.name}-finish-${index}`,
              color: material.color,
            }));
            if (Array.isArray(object.material)) {
              // Empty draw groups have no visible triangles. GLTFExporter would
              // emit them as unindexed primitives using the entire vertex buffer.
              mesh.geometry = object.geometry.clone();
              mesh.geometry.groups = mesh.geometry.groups.filter(({ count }) => count >= 3);
              if (!mesh.geometry.groups.length) return;
            } else if (modelId === "lite" && half === "base") {
              mesh.geometry = omitLiteStylusTip(object.geometry);
            }
            mesh.material = Array.isArray(object.material) ? materials : materials[0];
            mesh.userData = {};
            mesh.matrixAutoUpdate = false;
            mesh.matrix.copy(object.matrixWorld);
            halves[half].add(mesh);
            parts[half].push({
              name: mesh.name,
              scenePath: path,
              geometry: object.geometry.type,
              button: object.userData.button,
              control: object.userData.control,
              renderOrder: object.renderOrder,
              textured: sources.some((material) => Boolean(material.map)),
              omittedStylusTriangles: (object.geometry.index?.count - mesh.geometry.index?.count) / 3 || undefined,
            });
          }
        }
        object.children.forEach((child, i) => collect(child, half, `${path}/${child.name || child.type}[${i}]`));
      }
      collect(lid, "lid", lid.name);
      body.children.forEach((child, i) => {
        if (child !== lid) collect(child, "base", `${child.name || child.type}[${i}]`);
      });
    } finally {
      lid.rotation.x = angle;
      model.updateWorldMatrix(true, true);
    }

    async function encode(group) {
      const buffer = await new GLTFExporter().parseAsync(group, { binary: true });
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(",")[1]);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(new Blob([buffer]));
      });
    }
    return { parts, lid: await encode(halves.lid), base: await encode(halves.base) };
  }, {
    threeUrl: viteModule("three"),
    exporterUrl: viteModule("three/addons/exporters/GLTFExporter.js"),
    modelId,
  });
  for (const half of ["lid", "base"]) {
    writeFileSync(join(outDir, `${modelId}-${half}.glb`), Buffer.from(result[half], "base64"));
  }
  writeFileSync(join(outDir, `${modelId}-parts.json`), JSON.stringify(result.parts, null, 2) + "\n");
}

async function capture(page, view, fixed) {
  return page.evaluate(({ view, fixed }) => {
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
    if (fixed) {
      shot.position.fromArray(fixed.position);
      shot.quaternion.fromArray(fixed.quaternion);
      for (const key of ["fov", "near", "far", "aspect"]) shot[key] = fixed[key];
    }
    shot.updateProjectionMatrix();
    const pose = {
      position: shot.position.toArray(), quaternion: shot.quaternion.toArray(),
      fov: shot.fov, near: shot.near, far: shot.far, aspect: shot.aspect,
    };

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
      if (view.legacy) return { png: canvas.toDataURL("image/png").split(",")[1], pose };
      const projected = points.map((p) => p.project(shot));
      const xs = projected.map((p) => (p.x + 1) * canvas.width / 2);
      const ys = projected.map((p) => (1 - p.y) * canvas.height / 2);
      const padding = Math.round(canvas.width * 0.036);
      const left = fixed?.crop[0] ?? Math.max(0, Math.floor(Math.min(...xs)) - padding);
      const top = fixed?.crop[1] ?? Math.max(0, Math.floor(Math.min(...ys)) - padding);
      const width = fixed?.crop[2] ?? Math.min(canvas.width, Math.ceil(Math.max(...xs)) + padding) - left;
      const height = fixed?.crop[3] ?? Math.min(canvas.height, Math.ceil(Math.max(...ys)) + padding) - top;
      const cropped = document.createElement("canvas");
      cropped.width = width;
      cropped.height = height;
      cropped.getContext("2d").drawImage(canvas, left, top, width, height, 0, 0, width, height);
      return { png: cropped.toDataURL("image/png").split(",")[1], pose: { ...pose, crop: [left, top, width, height] } };
    } finally {
      fill?.removeFromParent();
      lid.rotation.x = angle;
      ground.forEach((object, i) => { object.visible = visibility[i]; });
    }
  }, { view, fixed });
}
