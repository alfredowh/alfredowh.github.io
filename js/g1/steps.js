// The Unitree G1 stepping onto platforms and down again, balanced by ETH Zurich's published policy
// "Watch Your Step". Same interface as G1Sim in sim.js, and also no DOM, so
// scripts/measure_g1_steps.mjs measures what a visitor plays with.
//
// The control loop copies hmnd's acceptance test (hmnd_locomotion/acceptance). Unlike the other two
// policies, this one sees the ground: one network predicts where both feet will land, the other
// reads the height of the ground around those two spots. Height map and speed are exact here; a real
// robot has to estimate both.
import { halfFloats } from "./carry.js";
import { FALL_Z, PUSH_S, loadModel } from "./sim.js";

export const STEP_CM = { min: 5, max: 30, start: 15 };
const CELL_M = 0.05; // height map resolution
const MAP_CELLS = [16, 10]; // cells to each side of the torso, forward and sideways
const PATCH = 3; // cells to each side of a predicted foothold
const TURN_GAIN = 0.5; // steer back to the path, like an operator would
const TURN_LIMIT = 0.5; // rad/s
const CLEAR_M = 0.8; // a platform this close to the robot keeps its height
const FALL_TILT_COS = Math.cos(Math.PI / 3);

const clamp = (v, limit) => Math.min(limit, Math.max(-limit, v));

function linear({ weight, bias }, x) {
  const out = new Float32Array(bias.length);
  for (let r = 0; r < out.length; r++) {
    let s = bias[r];
    const row = r * x.length;
    for (let k = 0; k < x.length; k++) s += weight[row + k] * x[k];
    out[r] = s;
  }
  return out;
}

function layerNorm({ weight, bias }, x) {
  const mean = x.reduce((a, b) => a + b, 0) / x.length;
  const spread = Math.sqrt(x.reduce((a, b) => a + (b - mean) ** 2, 0) / x.length + 1e-5);
  return x.map((v, i) => ((v - mean) / spread) * weight[i] + bias[i]);
}

export class G1StepSim {
  /** `meta` also needs `meshes` and `meshBuffer`: the robot's meshes are those of carry.bin. */
  constructor(mj, xml, meta, buffer) {
    this.mj = mj;
    this.cfg = meta.config;
    this.model = loadModel(mj, xml, meta, meta.meshBuffer);
    this.data = new mj.MjData(this.model);
    const layers = (net) => {
      const found = {};
      for (const [key, { at, shape }] of Object.entries(net)) {
        const [id, part] = key.split(".");
        (found[id] ??= {})[part] = halfFloats(buffer, at, shape.reduce((a, b) => a * b, 1));
      }
      return Object.keys(found).sort((a, b) => a - b).map((id) => found[id]);
    };
    this.actor = layers(meta.weights.actor);
    this.foot = layers(meta.weights.foot);
    this.torso = mj.mj_name2id(this.model, mj.mjtObj.mjOBJ_BODY.value, "torso_link");
    const bodies = [0, 1, 2].map((i) => mj.mj_name2id(this.model, mj.mjtObj.mjOBJ_BODY.value, `platform${i}`));
    this.scenery = new Set(bodies.map((b) => this.model.body_geomadr[b])); // drawn, but not part of the robot
    this.platforms = bodies.map((b) => ({ slot: this.model.body_mocapid[b], start: 0, y: 0, height: 0 }));
    this.period = this.cfg.platform_length + this.cfg.platform_gap;
    this.command = [0.5, 0, 0]; // forward m/s, sideways m/s, turn rad/s
    this.centring = 0.5; // rad of turn per metre beside the path; 0 only keeps the heading
    this.stepHeight = STEP_CM.start / 100;
    this.reset();
  }

  /** Height of the platforms in metres. One the robot is at keeps its height until it is past it. */
  setStep(height) {
    this.stepHeight = height;
    const x = this.data.qpos[0];
    for (const p of this.platforms) {
      const near = x > p.start - CLEAR_M && x < p.start + this.cfg.platform_length + CLEAR_M;
      if (!near) this.place(p, p.start, p.y);
    }
  }

  place(platform, start, y) {
    Object.assign(platform, { start, y, height: this.stepHeight });
    const at = platform.slot * 3;
    this.data.mocap_pos[at] = start + this.cfg.platform_length / 2;
    this.data.mocap_pos[at + 1] = y;
    this.data.mocap_pos[at + 2] = this.stepHeight - this.cfg.half_thickness;
  }

  /** Stand the robot up again. `noise`: { joints: 29 radians, x: metres, yaw: radians }. */
  reset(noise = null) {
    this.mj.mj_resetData(this.model, this.data);
    const { qpos, ctrl } = this.data;
    qpos[0] = noise?.x ?? 0;
    qpos[2] = this.cfg.start_height;
    qpos[3] = Math.cos((noise?.yaw ?? 0) / 2);
    qpos[6] = Math.sin((noise?.yaw ?? 0) / 2);
    this.cfg.default_angles.forEach((q, i) => {
      ctrl[i] = q;
      qpos[7 + i] = q + (noise?.joints[i] ?? 0);
    });
    this.platforms.forEach((p, i) => this.place(p, this.cfg.first_step + i * this.period, 0));
    this.action = new Float32Array(29);
    this.before = null;
    this.steps = 0;
    this.pushLeft = 0;
    this.force = [0, 0];
    this.fallen = false;
    this.mj.mj_forward(this.model, this.data);
  }

  get time() {
    return this.steps * this.cfg.simulation_dt;
  }

  /** Heading of the pelvis in the world (radians). */
  get yaw() {
    const q = this.data.qpos;
    return Math.atan2(2 * (q[3] * q[6] + q[4] * q[5]), 1 - 2 * (q[5] * q[5] + q[6] * q[6]));
  }

  /** Height of the ground at a point in the world. */
  ground(x, y) {
    for (const p of this.platforms) {
      if (x >= p.start && x <= p.start + this.cfg.platform_length && Math.abs(y - p.y) <= this.cfg.half_width) return p.height;
    }
    return 0;
  }

  /** Push the upper body with (fx, fy) newtons, world frame, for PUSH_S seconds. */
  push(fx, fy) {
    this.force = [fx, fy];
    this.pushLeft = Math.round(PUSH_S / this.cfg.simulation_dt);
  }

  get pushing() {
    return this.pushLeft > 0;
  }

  /** One physics step (2 ms); every tenth one starts with the policy. */
  step() {
    const { data } = this;
    if (this.steps % this.cfg.control_decimation === 0) this.control();
    const on = this.pushLeft > 0;
    data.xfrc_applied[this.torso * 6] = on ? this.force[0] : 0;
    data.xfrc_applied[this.torso * 6 + 1] = on ? this.force[1] : 0;
    if (on) this.pushLeft--;
    this.mj.mj_step(this.model, data);
    this.steps++;
    const q = data.qpos;
    // Next to an edge the lower side counts, because one foot may still be down there.
    const floor = Math.min(...[-0.4, 0, 0.4].map((dx) => this.ground(q[0] + dx, q[1])));
    const upright = 1 - 2 * (q[4] * q[4] + q[5] * q[5]);
    if (q[2] - floor < FALL_Z || upright < FALL_TILT_COS) this.fallen = true;
    for (const p of this.platforms) { // the path never ends: the last platform becomes the next one
      if (q[0] > p.start + this.period) this.place(p, p.start + this.platforms.length * this.period, 0);
    }
  }

  /** Where both feet will land, in the pelvis frame: [x, y] of the left and the right foot. */
  footholds(state) {
    const { foot_mean: mean, foot_std: std } = this.cfg;
    let x = Float32Array.from(state, (v, i) => (v - mean[i]) / std[i]);
    this.foot.forEach((layer, i) => {
      if (i % 2) x = layerNorm(layer, x).map((v) => (v > 0 ? v : 0.1 * v)); // leaky ReLU
      else x = linear(layer, x);
    });
    return [[x[0], x[1]], [x[2], x[3]]];
  }

  /** Ground heights on 7 x 7 cells of the torso's height map around one foothold. */
  scan([fx, fy], pelvis) {
    const { qpos, xpos, xmat } = this.data;
    const p = this.torso * 3;
    const m = this.torso * 9;
    const away = [0, 1, 2].map((r) => qpos[r] + pelvis[r][0] * fx + pelvis[r][1] * fy - xpos[p + r]);
    const centre = [0, 1].map((c) => {
      const local = xmat[m + c] * away[0] + xmat[m + 3 + c] * away[1] + xmat[m + 6 + c] * away[2];
      return Math.round(local / CELL_M);
    });
    const yaw = Math.atan2(xmat[m + 3], xmat[m]);
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    const heights = [];
    for (let i = -PATCH; i <= PATCH; i++) {
      for (let j = -PATCH; j <= PATCH; j++) {
        const u = clamp(centre[0] + i, MAP_CELLS[0]) * CELL_M;
        const v = clamp(centre[1] + j, MAP_CELLS[1]) * CELL_M;
        const ground = this.ground(xpos[p] + cos * u - sin * v, xpos[p + 1] + sin * u + cos * v);
        heights.push(clamp(xpos[p + 2] - ground - 0.5, 1));
      }
    }
    return heights;
  }

  control() {
    const { qpos: q, qvel: v, ctrl } = this.data;
    const { default_angles: rest, joint_order: order } = this.cfg;
    const [w, x, y, z] = [q[3], q[4], q[5], q[6]];
    const pelvis = [
      [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
      [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
      [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
    ];
    const heading = clamp(-this.centring * q[1], 0.3);
    this.command[2] = clamp(TURN_GAIN * (heading - this.yaw), TURN_LIMIT);
    const velocity = [0, 1, 2].map((c) => pelvis[0][c] * v[0] + pelvis[1][c] * v[1] + pelvis[2][c] * v[2]);
    const gyro = [v[3], v[4], v[5]];
    const gravity = pelvis[2].map((g) => -g);
    const angles = order.map((i) => q[7 + i] - rest[i]);
    const speeds = order.map((i) => v[6 + i]);
    const now = [...velocity, ...gyro, ...gravity, ...this.command, ...angles, ...speeds];
    const feet = this.footholds(this.before ?? now); // it was trained on the state one step ago
    this.before = now;
    let out = Float32Array.from([
      ...velocity, ...gyro.map((g) => g * 0.2), ...gravity, ...this.command, ...angles,
      ...speeds.map((s) => s * 0.05), ...Array.from(this.action, (a) => clamp(a, 10)),
      ...feet.flatMap((foot) => [...foot, ...this.scan(foot, pelvis)]),
    ]);
    this.actor.forEach((layer, i) => {
      out = linear(layer, out);
      if (i < this.actor.length - 1) out = out.map((a) => (a > 0 ? a : Math.expm1(a))); // ELU
    });
    this.action = out;
    order.forEach((joint, i) => {
      ctrl[joint] = rest[joint] + this.cfg.action_scale * out[i];
    });
  }
}
