// The G1 demo on the page: draws the simulation and turns clicks into pushes. Three walkers,
// each loaded when chosen: Unitree's policy (sim.js), my own that carries a box (carry.js), and
// ETH Zurich's that steps onto platforms (steps.js).
// Loaded only when a visitor presses the play button (see js/main.js).
import * as THREE from "../vendor/three.js";
import loadMujoco from "../vendor/mujoco.js";
import { G1CarrySim, MAX_BOX_KG } from "./carry.js";
import { G1Sim } from "./sim.js";
import { G1StepSim, STEP_CM } from "./steps.js";

const ASSETS = new URL("../../assets/g1/", import.meta.url);
const CLICK_PX = 6; // a pointer that moves less than this is a click, not a camera drag
const JUDGE_S = 4; // simulated seconds after a push before it counts as survived
const CENTRE_Z = 0.68; // the camera looks at this height above the ground
const LIGHT = 0xd9dde3;
const DARK = 0x2c3038;
const CARTON = 0xb98a56;
const PLATFORM = 0x8fa3bd;

async function get(name) {
  const response = await fetch(new URL(name, ASSETS));
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  return response;
}

async function loadPhysics() {
  const packed = await get("mujoco.wasm.gz");
  const wasm = new Response(packed.body.pipeThrough(new DecompressionStream("gzip")));
  return loadMujoco({ wasmBinary: await wasm.arrayBuffer() });
}

const WALKERS = {
  push: { Sim: G1Sim, scene: "scene.xml", name: "g1" },
  carry: { Sim: G1CarrySim, scene: "carry.xml", name: "carry" },
  steps: { Sim: G1StepSim, scene: "steps.xml", name: "steps", meshes: "carry" }, // the same robot as in carry
};

const getJson = (name) => get(`${name}.json`).then((r) => r.json());
const getBin = (name) => get(`${name}.bin`).then((r) => r.arrayBuffer());

async function loadSim(physics, walker) {
  const { Sim, scene, name, meshes } = WALKERS[walker];
  const [mj, xml, meta, buffer, shared, meshBuffer] = await Promise.all([
    physics,
    get(scene).then((r) => r.text()),
    getJson(name),
    getBin(name),
    meshes && getJson(meshes),
    meshes && getBin(meshes),
  ]);
  if (meshes) Object.assign(meta, { meshes: shared.meshes, meshBuffer });
  return new Sim(mj, xml, meta, buffer);
}

/** Geometry of one MuJoCo mesh, with normals smoothed except across sharp edges. */
function meshGeometry(model, id) {
  const v0 = model.mesh_vertadr[id] * 3;
  const f0 = model.mesh_faceadr[id] * 3;
  const nf = model.mesh_facenum[id];
  const verts = model.mesh_vert;
  const faces = model.mesh_face;
  const position = new Float32Array(nf * 9);
  const normal = new Float32Array(nf * 9);
  const faceNormals = [];
  const atVertex = new Map();
  for (let f = 0; f < nf; f++) {
    const p = [0, 1, 2].map((k) => {
      const i = faces[f0 + f * 3 + k];
      if (!atVertex.has(i)) atVertex.set(i, []);
      atVertex.get(i).push(f);
      return new THREE.Vector3(verts[v0 + i * 3], verts[v0 + i * 3 + 1], verts[v0 + i * 3 + 2]);
    });
    p.forEach((q, k) => q.toArray(position, f * 9 + k * 3));
    faceNormals.push(p[1].sub(p[0]).cross(p[2].sub(p[0]))); // length = twice the area
  }
  const unit = faceNormals.map((n) => n.clone().normalize());
  const sum = new THREE.Vector3();
  for (let f = 0; f < nf; f++) {
    for (let k = 0; k < 3; k++) {
      sum.set(0, 0, 0);
      for (const g of atVertex.get(faces[f0 + f * 3 + k])) {
        if (unit[g].dot(unit[f]) > 0.75) sum.add(faceNormals[g]);
      }
      sum.normalize().toArray(normal, f * 9 + k * 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  return geometry;
}

/** A box with these half sizes. The bundled three.js leaves out its own BoxGeometry. */
function boxGeometry(half) {
  const position = [];
  const normal = [];
  for (let axis = 0; axis < 3; axis++) {
    for (const side of [1, -1]) {
      const corner = (u, v) => {
        const p = [0, 0, 0];
        p[axis] = side * half[axis];
        p[(axis + 1) % 3] = u * half[(axis + 1) % 3];
        p[(axis + 2) % 3] = v * side * half[(axis + 2) % 3]; // keeps every face pointing outwards
        return p;
      };
      const [a, b, c, d] = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
      const n = [0, 0, 0];
      n[axis] = side;
      for (const point of [a, b, c, a, c, d]) {
        position.push(...point);
        normal.push(...n);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(normal), 3));
  return geometry;
}

function floorTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const g = canvas.getContext("2d");
  g.fillStyle = "#e9ecf1";
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = "#cfd5de";
  g.lineWidth = 4;
  g.strokeRect(0, 0, 256, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

class View {
  constructor(canvas, sim) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xdfe4eb);
    this.scene.fog = new THREE.Fog(0xdfe4eb, 6, 16);
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 40);
    this.camera.up.set(0, 0, 1); // MuJoCo's world: z is up
    this.elevation = 0.16;
    this.centre = new THREE.Vector3(0, 0, CENTRE_Z);

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xb4bac4, 2.1));
    this.sun = new THREE.DirectionalLight(0xffffff, 2.4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    Object.assign(this.sun.shadow.camera, { left: -1.6, right: 1.6, top: 1.6, bottom: -1.6, near: 0.5, far: 9 });
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target);

    this.floor = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.95 }),
    );
    this.floor.material.map.repeat.set(80, 80); // 0.5 m tiles
    this.floor.receiveShadow = true;
    this.scene.add(this.floor);

    const red = new THREE.MeshStandardMaterial({ color: 0xe5484d, roughness: 0.6 });
    this.arrow = new THREE.Group(); // points along +y, its tip at the origin
    this.shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1, 12), red);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.11, 20), red);
    head.position.y = -0.055;
    this.arrow.add(this.shaft, head);
    this.arrow.visible = false;
    this.scene.add(this.arrow);
    this.show(sim);
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.resize();
  }

  /** Draw this simulation from now on. The bodies of each one are built once. */
  show(sim) {
    if (this.robot) this.scene.remove(this.robot);
    this.sim = sim;
    if (!sim.drawn) {
      this.buildRobot();
      sim.drawn = { robot: this.robot, parts: this.parts };
    }
    Object.assign(this, sim.drawn);
    this.scene.add(this.robot);
    this.arrowFor = 0;
    // The camera's angle around the robot, 0 = in front of it. Steps are easier to see from behind.
    this.azimuth = sim.scenery ? -2.05 : -0.95;
  }

  buildRobot() {
    const { model } = this.sim;
    const boxType = this.sim.mj.mjtGeom.mjGEOM_BOX.value;
    const geometries = new Map();
    this.robot = new THREE.Group();
    this.parts = [];
    for (let g = 0; g < model.ngeom; g++) {
      if (model.geom_group[g] !== 1) continue; // group 1: what a visitor sees
      if (model.geom_type[g] === boxType) {
        const scenery = Boolean(this.sim.scenery?.has(g));
        const [x, y, z] = model.geom_size.slice(g * 3, g * 3 + 3);
        const box = new THREE.Mesh(
          boxGeometry([x, y, z]),
          new THREE.MeshStandardMaterial({ color: scenery ? PLATFORM : CARTON, roughness: 0.85 }),
        );
        box.castShadow = box.receiveShadow = true;
        box.matrixAutoUpdate = false;
        box.userData.scenery = scenery;
        this.robot.add(box);
        this.parts.push({ g, part: box });
        continue;
      }
      const id = model.geom_dataid[g];
      if (!geometries.has(id)) geometries.set(id, meshGeometry(model, id));
      const dark = model.geom_rgba[g * 4] < 0.5;
      const part = new THREE.Mesh(
        geometries.get(id),
        new THREE.MeshStandardMaterial({ color: dark ? DARK : LIGHT, roughness: dark ? 0.45 : 0.5, metalness: 0.15 }),
      );
      part.castShadow = part.receiveShadow = true;
      part.matrixAutoUpdate = false;
      this.robot.add(part);
      this.parts.push({ g, part });
    }
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** The horizontal direction the camera looks in: a click pushes the robot away from the viewer. */
  clickDirection(event) {
    const box = this.canvas.getBoundingClientRect();
    const at = new THREE.Vector2(
      ((event.clientX - box.left) / box.width) * 2 - 1,
      1 - ((event.clientY - box.top) / box.height) * 2,
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(at, this.camera);
    const [hit] = ray.intersectObject(this.robot);
    if (!hit || hit.object.userData.scenery) return null;
    const { x, y } = ray.ray.direction;
    return Math.atan2(y, x);
  }

  draw(dt) {
    const { data } = this.sim;
    const pos = data.geom_xpos;
    const mat = data.geom_xmat;
    for (const { g, part } of this.parts) {
      const m = g * 9;
      const p = g * 3;
      part.matrix.set(
        mat[m], mat[m + 1], mat[m + 2], pos[p],
        mat[m + 3], mat[m + 4], mat[m + 5], pos[p + 1],
        mat[m + 6], mat[m + 7], mat[m + 8], pos[p + 2],
        0, 0, 0, 1,
      );
    }
    this.robot.updateMatrixWorld(true);
    const [x, y, z] = data.qpos;
    const follow = 1 - Math.exp(-6 * dt);
    this.centre.x += (x - this.centre.x) * follow;
    this.centre.y += (y - this.centre.y) * follow;
    const ground = this.sim.ground?.(x, y) ?? 0; // rise and sink with the robot, not with its steps
    this.centre.z += (CENTRE_Z + ground - this.centre.z) * (1 - Math.exp(-2.5 * dt));
    const distance = 2.9;
    const c = Math.cos(this.elevation);
    this.camera.position.set(
      this.centre.x + distance * c * Math.cos(this.azimuth),
      this.centre.y + distance * c * Math.sin(this.azimuth),
      this.centre.z + distance * Math.sin(this.elevation),
    );
    this.camera.lookAt(this.centre);
    this.sun.position.set(this.centre.x + 1.5, this.centre.y - 2, 4);
    this.sun.target.position.copy(this.centre);
    // keep the floor under the robot, in whole tiles so that its pattern stays still
    this.floor.position.set(Math.round(this.centre.x * 2) / 2, Math.round(this.centre.y * 2) / 2, 0);

    const [fx, fy] = this.sim.force;
    this.arrow.visible = this.arrowFor > 0;
    if (this.arrow.visible) {
      this.arrowFor -= dt;
      const force = Math.hypot(fx, fy);
      const direction = new THREE.Vector3(fx / force, fy / force, 0);
      const length = 0.15 + force / 900;
      this.shaft.scale.y = length;
      this.shaft.position.y = -0.11 - length / 2;
      this.arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
      this.arrow.position.set(x, y, z + 0.28).addScaledVector(direction, -0.17);
    }
    this.renderer.render(this.scene, this.camera);
  }
}

const LABELS = {
  push: "Simulated Unitree G1 walking. Click it to push it, drag to look around.",
  carry: "Simulated Unitree G1 walking with a box in its hands. Click it to push it, drag to look around.",
  steps: "Simulated Unitree G1 stepping onto platforms and down again. Click it to push it, drag to look around.",
};
const HINTS = {
  push: "Click the robot to push it. Drag to look around.",
  carry: "Change the weight, or click the robot to push it.",
  steps: "Change the next step, or click the robot to push it.",
};

/** Replace the content of `root` with the demo: the 3D view and its controls (css: .g1-*). `start` is the first walker. */
export async function mount(root, start = "push") {
  const physics = loadPhysics();
  let sim = await loadSim(physics, start);
  const sims = { [start]: sim };
  root.innerHTML = `
    <div class="g1-stage">
      <canvas aria-label="${LABELS[start]}"></canvas>
      <p class="g1-status" role="status"></p>
    </div>
    <div class="g1-controls">
      <div class="g1-walkers" role="group" aria-label="Walking policy">
        <button type="button" data-walker="push" aria-pressed="${start === "push"}">Unitree: walk</button>
        <button type="button" data-walker="carry" aria-pressed="${start === "carry"}">Mine: box</button>
        <button type="button" data-walker="steps" aria-pressed="${start === "steps"}">ETH: steps</button>
      </div>
      <label data-box ${start === "carry" ? "" : "hidden"}>Box <input type="range" min="0" max="${MAX_BOX_KG}" step="0.5" value="3" aria-label="Weight of the box in kilograms"> <output>3 kg</output></label>
      <label data-step ${start === "steps" ? "" : "hidden"}>Step <input type="range" min="${STEP_CM.min}" max="${STEP_CM.max}" step="1" value="${STEP_CM.start}" aria-label="Height of the next step in centimetres"> <output>${STEP_CM.start} cm</output></label>
      <label data-force>Push <input type="range" min="50" max="400" step="10" value="120" aria-label="Push force in newtons"> <output>120 N</output></label>
      <button type="button" data-push="left">Left</button>
      <button type="button" data-push="right">Right</button>
      <button type="button" data-push="front">Forward</button>
      <button type="button" data-push="back">Back</button>
      <button type="button" data-reset>Reset</button>
    </div>`;
  const canvas = root.querySelector("canvas");
  const status = root.querySelector(".g1-status");
  const slider = root.querySelector("[data-force] input");
  const output = root.querySelector("[data-force] output");
  const boxLabel = root.querySelector("[data-box]");
  const boxSlider = boxLabel.querySelector("input");
  const stepLabel = root.querySelector("[data-step]");
  const stepSlider = stepLabel.querySelector("input");
  const view = new View(canvas, sim);
  let score = { stood: 0, pushes: 0 };
  let pending = null; // the push being judged: { force, at }
  let fellAt = null;

  const say = (text, tone = "") => {
    status.textContent = text;
    status.dataset.tone = tone;
  };
  const tally = () => `${score.stood} of ${score.pushes} pushes survived`;

  const reset = () => {
    sim.reset();
    view.centre.set(0, 0, view.centre.z);
    pending = null;
    fellAt = null;
    say(score.pushes ? `${tally()}. Click the robot to push it again.` : HINTS[chosen]);
  };
  const push = (angle) => {
    if (sim.fallen || sim.dropped || pending) return;
    const force = Number(slider.value);
    sim.push(force * Math.cos(angle), force * Math.sin(angle));
    view.arrowFor = 0.45;
    pending = { force, at: sim.time };
    say(`${force} N for 0.2 s…`);
  };

  slider.addEventListener("input", () => {
    output.textContent = `${slider.value} N`;
  });
  boxSlider.addEventListener("input", () => {
    boxLabel.querySelector("output").textContent = `${boxSlider.value} kg`;
    sim.setBox?.(Number(boxSlider.value));
  });
  stepSlider.addEventListener("input", () => {
    stepLabel.querySelector("output").textContent = `${stepSlider.value} cm`;
    sim.setStep?.(Number(stepSlider.value) / 100);
  });
  const walkers = [...root.querySelectorAll("[data-walker]")];
  let chosen = start;
  const choose = async (walker) => {
    if (walker === chosen) return;
    chosen = walker;
    if (!sims[walker]) say("Loading the other policy…");
    try {
      sims[walker] ??= await loadSim(physics, walker);
      if (walker !== chosen) return; // the visitor switched back while it was loading
      view.show(sims[walker]);
    } catch (error) {
      console.error(error);
      view.show(sim);
      chosen = Object.keys(sims).find((key) => sims[key] === sim);
      say("The other policy could not be loaded.", "bad");
      return;
    }
    sim = sims[walker];
    sim.setBox?.(Number(boxSlider.value));
    sim.setStep?.(Number(stepSlider.value) / 100);
    boxLabel.hidden = !sim.setBox;
    stepLabel.hidden = !sim.setStep;
    for (const b of walkers) b.setAttribute("aria-pressed", String(b.dataset.walker === walker));
    canvas.setAttribute("aria-label", LABELS[walker]);
    score = { stood: 0, pushes: 0 };
    owed = 0;
    reset();
  };
  for (const button of walkers) button.addEventListener("click", () => choose(button.dataset.walker));
  const turn = { front: 0, left: Math.PI / 2, back: Math.PI, right: -Math.PI / 2 };
  for (const button of root.querySelectorAll("[data-push]")) {
    button.addEventListener("click", () => push(sim.yaw + turn[button.dataset.push]));
  }
  root.querySelector("[data-reset]").addEventListener("click", reset);

  let drag = null;
  canvas.addEventListener("pointerdown", (e) => {
    drag = { x: e.clientX, y: e.clientY, moved: 0 };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
    drag.moved += Math.abs(dx) + Math.abs(dy);
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (drag.moved < CLICK_PX) return;
    view.azimuth -= dx * 0.008;
    view.elevation = Math.min(1.2, Math.max(0.02, view.elevation + dy * 0.005));
  });
  canvas.addEventListener("pointerup", (e) => {
    if (drag && drag.moved < CLICK_PX) {
      const angle = view.clickDirection(e);
      if (angle !== null) push(angle);
    }
    drag = null;
  });
  canvas.addEventListener("pointercancel", () => {
    drag = null;
  });

  let visible = true;
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
  }).observe(root);

  let last = performance.now();
  let owed = 0; // simulated seconds still to run
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000); // a slow frame slows time, it never jumps
    last = now;
    requestAnimationFrame(frame);
    if (!visible || document.hidden) return;
    owed += dt;
    while (owed >= sim.cfg.simulation_dt) {
      sim.step();
      owed -= sim.cfg.simulation_dt;
    }
    if ((sim.fallen || sim.dropped) && fellAt === null) {
      fellAt = now;
      if (pending) score.pushes++;
      const what = sim.dropped ? "It lost its balance and dropped the box" : "It fell";
      say(pending ? `${what} at ${pending.force} N. ${tally()}. Standing up again…` : `${what}. Standing up again…`, "bad");
      pending = null;
    } else if (pending && sim.time - pending.at > JUDGE_S) {
      score.pushes++;
      score.stood++;
      say(`It kept its balance at ${pending.force} N. ${tally()}.`, "good");
      pending = null;
    }
    if (fellAt !== null && now - fellAt > 3000) reset();
    view.draw(dt);
  };
  reset();
  requestAnimationFrame(frame);
  return { get sim() { return sim; }, view, push, choose };
}
