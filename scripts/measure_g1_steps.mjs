// How high a step can the G1 climb in the demo? Runs the demo's own simulation (js/g1/steps.js)
// headless and writes assets/g1/steps_results.json.
//
//     node scripts/measure_g1_steps.mjs
//
// Each trial: a random initial pose and distance to the first edge, then a walk at 0.5 m/s. It
// passes if the robot goes up and down two platforms without falling. Seeded, so the file is
// reproducible.
import { writeFileSync } from "node:fs";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { loadStepSim } from "./g1_node.mjs";

const TRIALS = 20;
const PLATFORMS = 2;
const LIMIT_S = 30;
const HEIGHTS = [5, 10, 15, 20, 25, 30]; // cm
const SEED = 1;

function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

if (isMainThread) {
  const results = await Promise.all(HEIGHTS.map((height) => new Promise((resolve, reject) => {
    new Worker(new URL(import.meta.url), { workerData: height }).on("message", resolve).on("error", reject);
  })));
  for (const r of results) console.log(`${r.height_cm} cm: ${r.passed}/${TRIALS} passed, ${r.fell} fell`);
  const out = { speed_m_s: 0.5, platforms: PLATFORMS, trials: TRIALS, seed: SEED, results };
  writeFileSync(new URL("../assets/g1/steps_results.json", import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
} else {
  const sim = await loadStepSim();
  const { first_step: first, platform_length: length } = sim.cfg;
  const goal = first + (PLATFORMS - 1) * sim.period + length + 0.5;
  let passed = 0;
  let fell = 0;
  sim.stepHeight = workerData / 100;
  for (let trial = 0; trial < TRIALS; trial++) {
    const rand = mulberry32(SEED * 1000 + trial); // the same trials at every height
    const noise = (size) => (rand() - 0.5) * 2 * size;
    sim.reset({ joints: Array.from({ length: 29 }, () => noise(0.03)), x: noise(0.3), yaw: noise(0.1) });
    while (!sim.fallen && sim.time < LIMIT_S && sim.data.qpos[0] < goal) sim.step();
    if (sim.fallen) fell++;
    else if (sim.data.qpos[0] >= goal) passed++;
  }
  parentPort.postMessage({ height_cm: workerData, passed, fell });
}
