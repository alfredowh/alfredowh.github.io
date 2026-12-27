// How heavy a box can the G1 carry in the demo? Runs the demo's own simulation (js/g1/carry.js)
// headless and writes assets/g1/carry_results.json.
//
//     node scripts/measure_g1_carry.mjs
//
// Each trial: a random initial joint offset, then a 10 s walk. It passes if the robot stays up,
// keeps the box and covers 70 to 130% of the commanded distance. Seeded, so the file is reproducible.
import { writeFileSync } from "node:fs";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { loadCarrySim } from "./g1_node.mjs";

const TRIALS = 20;
const SECONDS = 10;
const BOXES = [0, 1, 2, 3, 4, 5]; // kg
const SPEEDS = [0.4, 0.6, 0.8]; // m/s
const SEED = 1;
const WORKERS = 6;

function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

if (isMainThread) {
  const cells = SPEEDS.flatMap((speed) => BOXES.map((box) => ({ speed_m_s: speed, box_kg: box })));
  const parts = Array.from({ length: WORKERS }, (_, w) => cells.filter((_, i) => i % WORKERS === w));
  const done = await Promise.all(parts.map((part) => new Promise((resolve, reject) => {
    new Worker(new URL(import.meta.url), { workerData: part }).on("message", resolve).on("error", reject);
  })));
  const key = (r) => r.speed_m_s * 1000 + r.box_kg;
  const results = done.flat().sort((a, b) => key(a) - key(b));
  for (const speed of SPEEDS) {
    console.log(`${speed} m/s`, results.filter((r) => r.speed_m_s === speed)
      .map((r) => `${r.box_kg}kg ${r.passed}/${TRIALS} (up ${r.stood})`).join("  "));
  }
  const out = { seconds: SECONDS, trials: TRIALS, seed: SEED, box: "in both hands, 30 x 30 x 15 cm", results };
  writeFileSync(new URL("../assets/g1/carry_results.json", import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
} else {
  const sim = await loadCarrySim();
  parentPort.postMessage(workerData.map((cell) => {
    let stood = 0;
    let passed = 0;
    sim.setBox(cell.box_kg);
    sim.command[0] = cell.speed_m_s;
    for (let trial = 0; trial < TRIALS; trial++) {
      const rand = mulberry32(SEED * 1000 + trial); // the same trials in every cell
      sim.reset(Array.from({ length: 15 }, () => (rand() - 0.5) * 0.06));
      for (let i = 0; i < SECONDS / sim.cfg.simulation_dt && !sim.fallen; i++) sim.step();
      if (sim.dropped) continue; // also true for every fall
      stood++;
      const share = sim.data.qpos[0] / (cell.speed_m_s * SECONDS);
      if (share >= 0.7 && share <= 1.3) passed++;
    }
    return { ...cell, stood, passed };
  }));
}
