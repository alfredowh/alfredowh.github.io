// How hard can you push the G1 before it falls? Runs the demo's own simulation
// (js/g1/sim.js) headless and writes assets/g1/push_results.json.
//
//     node scripts/measure_g1_push.mjs
//
// Each trial: a random initial joint offset, walk at 0.5 m/s, push the upper body for 0.2 s at a
// random moment of the gait, then 5 s to recover. Seeded, so the file is reproducible.
import { writeFileSync } from "node:fs";
import { loadSim } from "./g1_node.mjs";

const TRIALS = 20;
const FORCES = [50, 100, 150, 200, 250, 300, 350, 400]; // newtons
const DIRECTIONS = { "from behind": 0, "from the front": Math.PI, "from its right": Math.PI / 2, "from its left": -Math.PI / 2 };
const SEED = 1;

function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const { sim, PUSH_S } = await loadSim();
const dt = sim.cfg.simulation_dt;
const results = [];
for (const [direction, angle] of Object.entries(DIRECTIONS)) {
  for (const force of FORCES) {
    let stood = 0;
    for (let trial = 0; trial < TRIALS; trial++) {
      const rand = mulberry32(SEED * 1000 + trial); // the same trials for every force and direction
      sim.reset(Array.from({ length: 12 }, () => (rand() - 0.5) * 0.06));
      const pushAt = Math.round((3 + rand() * 0.8) / dt);
      for (let i = 0; i < pushAt; i++) sim.step();
      if (sim.fallen) throw new Error("fell before the push");
      const a = sim.yaw + angle;
      sim.push(force * Math.cos(a), force * Math.sin(a));
      for (let i = 0; i < Math.round((PUSH_S + 5) / dt) && !sim.fallen; i++) sim.step();
      if (!sim.fallen) stood++;
    }
    results.push({ direction, force_N: force, stood, trials: TRIALS });
  }
  console.log(direction.padEnd(16), results.slice(-FORCES.length).map((r) => `${r.force_N}N ${r.stood}/${TRIALS}`).join("  "));
}
const out = { push_s: PUSH_S, command_m_s: sim.command[0], recover_s: 5, seed: SEED, mass_kg: +sim.model.body_subtreemass[0].toFixed(1), results };
writeFileSync(new URL("../assets/g1/push_results.json", import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
