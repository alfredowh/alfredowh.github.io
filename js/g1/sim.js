// The Unitree G1 walking in MuJoCo (WebAssembly), balanced by Unitree's pretrained policy.
// No DOM here: the page (demo.js) and the measurement (scripts/measure_g1_push.mjs) run this
// same file, so the numbers on the page describe what a visitor plays with.
//
// The control loop copies unitree_rl_gym's deploy/deploy_mujoco/deploy_mujoco.py:
// PD torques at 500 Hz, policy at 50 Hz, the same 47 observations.

/** A push is a constant force on the upper body for this long (seconds). */
export const PUSH_S = 0.2;
/** Below this pelvis height (metres) the robot counts as fallen; standing it is about 0.78. */
export const FALL_Z = 0.5;

const sigmoid = (x) => 1 / (1 + Math.exp(-x));

/** The policy network: one LSTM layer (64) and a small ELU head (32) to 12 joint targets. */
class Policy {
  constructor(weights, buffer) {
    this.w = {};
    for (const [name, { shape, at }] of Object.entries(weights)) {
      this.w[name] = new Float32Array(buffer, at, shape.reduce((a, b) => a * b, 1));
    }
    this.nHidden = weights["actor.0.weight"].shape[1];
    this.reset();
  }

  reset() {
    this.h = new Float32Array(this.nHidden);
    this.c = new Float32Array(this.nHidden);
  }

  step(obs) {
    const n = this.nHidden;
    const { w, h, c } = this;
    const wi = w["memory.weight_ih_l0"];
    const wh = w["memory.weight_hh_l0"];
    const gates = new Float32Array(4 * n); // input, forget, cell, output (PyTorch's order)
    for (let r = 0; r < 4 * n; r++) {
      let s = w["memory.bias_ih_l0"][r] + w["memory.bias_hh_l0"][r];
      for (let k = 0; k < obs.length; k++) s += wi[r * obs.length + k] * obs[k];
      for (let k = 0; k < n; k++) s += wh[r * n + k] * h[k];
      gates[r] = s;
    }
    for (let i = 0; i < n; i++) {
      c[i] = sigmoid(gates[n + i]) * c[i] + sigmoid(gates[i]) * Math.tanh(gates[2 * n + i]);
      h[i] = sigmoid(gates[3 * n + i]) * Math.tanh(c[i]);
    }
    const hidden = linear(w["actor.0.weight"], w["actor.0.bias"], h);
    for (let i = 0; i < hidden.length; i++) hidden[i] = hidden[i] > 0 ? hidden[i] : Math.expm1(hidden[i]);
    return linear(w["actor.2.weight"], w["actor.2.bias"], hidden);
  }
}

function linear(weight, bias, x) {
  const out = new Float32Array(bias.length);
  for (let r = 0; r < out.length; r++) {
    let s = bias[r];
    for (let k = 0; k < x.length; k++) s += weight[r * x.length + k] * x[k];
    out[r] = s;
  }
  return out;
}

/** Rebuild a binary STL from the quantised mesh: the format MuJoCo reads. */
function toStl(mesh, buffer) {
  const v = new Uint16Array(buffer, mesh.v, mesh.nv * 3);
  const f = new Uint16Array(buffer, mesh.f, mesh.nf * 3);
  const out = new DataView(new ArrayBuffer(84 + mesh.nf * 50));
  out.setUint32(80, mesh.nf, true);
  for (let t = 0; t < mesh.nf; t++) {
    for (let k = 0; k < 3; k++) {
      for (let a = 0; a < 3; a++) {
        const value = mesh.lo[a] + (v[f[t * 3 + k] * 3 + a] / 65535) * mesh.size[a];
        out.setFloat32(84 + t * 50 + 12 + k * 12 + a * 4, value, true);
      }
    }
  }
  return new Uint8Array(out.buffer);
}

/** Build the MuJoCo model from the scene and the quantised meshes. */
export function loadModel(mj, xml, meta, buffer) {
  const vfs = new mj.MjVFS();
  for (const mesh of meta.meshes) vfs.addBuffer(mesh.file, toStl(mesh, buffer));
  const model = mj.MjModel.from_xml_string(xml, vfs);
  vfs.delete();
  return model;
}

export class G1Sim {
  /**
   * @param mj     the loaded MuJoCo module
   * @param xml    assets/g1/scene.xml
   * @param meta   assets/g1/g1.json
   * @param buffer assets/g1/g1.bin
   */
  constructor(mj, xml, meta, buffer) {
    this.mj = mj;
    this.cfg = meta.config;
    this.model = loadModel(mj, xml, meta, buffer);
    this.data = new mj.MjData(this.model);
    this.policy = new Policy(meta.weights, buffer);
    this.command = [0.5, 0, 0]; // forward m/s, sideways m/s, turn rad/s
    this.reset();
  }

  /** Stand the robot up again. `noise` is added to the 12 joint angles (radians). */
  reset(noise = null) {
    this.mj.mj_resetData(this.model, this.data);
    if (noise) {
      const qpos = this.data.qpos;
      for (let i = 0; i < 12; i++) qpos[7 + i] += noise[i];
    }
    this.policy.reset();
    this.action = new Float32Array(12);
    this.target = Float64Array.from(this.cfg.default_angles);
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

  /** Push the upper body with (fx, fy) newtons, world frame, for PUSH_S seconds. */
  push(fx, fy) {
    this.force = [fx, fy];
    this.pushLeft = Math.round(PUSH_S / this.cfg.simulation_dt);
  }

  get pushing() {
    return this.pushLeft > 0;
  }

  /** One physics step (2 ms); every tenth one also runs the policy. */
  step() {
    const { cfg, data } = this;
    const pelvis = 1;
    const q = data.qpos;
    const v = data.qvel;
    const ctrl = data.ctrl;
    for (let i = 0; i < 12; i++) {
      ctrl[i] = (this.target[i] - q[7 + i]) * cfg.kps[i] - v[6 + i] * cfg.kds[i];
    }
    const applied = data.xfrc_applied;
    const on = this.pushLeft > 0;
    applied[pelvis * 6] = on ? this.force[0] : 0;
    applied[pelvis * 6 + 1] = on ? this.force[1] : 0;
    if (on) this.pushLeft--;
    this.mj.mj_step(this.model, data);
    this.steps++;
    if (this.steps % cfg.control_decimation === 0) this.control();
    if (data.qpos[2] < FALL_Z) this.fallen = true;
  }

  observe() {
    const { cfg, data } = this;
    const q = data.qpos;
    const v = data.qvel;
    const [w, x, y, z] = [q[3], q[4], q[5], q[6]];
    const obs = new Float32Array(cfg.num_obs);
    for (let i = 0; i < 3; i++) {
      obs[i] = v[3 + i] * cfg.ang_vel_scale;
      obs[6 + i] = this.command[i] * cfg.cmd_scale[i];
    }
    obs[3] = 2 * (-z * x + w * y);
    obs[4] = -2 * (z * y + w * x);
    obs[5] = 1 - 2 * (w * w + z * z);
    for (let i = 0; i < 12; i++) {
      obs[9 + i] = (q[7 + i] - cfg.default_angles[i]) * cfg.dof_pos_scale;
      obs[21 + i] = v[6 + i] * cfg.dof_vel_scale;
      obs[33 + i] = this.action[i];
    }
    const phase = (this.time % 0.8) / 0.8;
    obs[45] = Math.sin(2 * Math.PI * phase);
    obs[46] = Math.cos(2 * Math.PI * phase);
    return obs;
  }

  control() {
    this.action = this.policy.step(this.observe());
    for (let i = 0; i < 12; i++) {
      this.target[i] = this.action[i] * this.cfg.action_scale + this.cfg.default_angles[i];
    }
  }
}
