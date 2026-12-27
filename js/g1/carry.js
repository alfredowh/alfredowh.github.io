// The Unitree G1 carrying a box in both hands, balanced by my own policy. Same interface as G1Sim in sim.js,
// and also no DOM, so scripts/measure_g1_carry.mjs measures what a visitor plays with.
//
// The control loop copies hmnd's acceptance test (hmnd_locomotion/acceptance): the motors'
// position control runs inside MuJoCo at 500 Hz, the policy at 50 Hz. It reads the last five
// steps of what the robot can feel. The weight of the box is not among them.
//
// The policy learned with a box on its chest and never saw arms that hold something. So the arms
// keep a fixed holding pose, the box is attached to both hands, and the policy is shown arms at rest.
// Once the robot tips over, the hands let go and the box falls as a loose object.
import { FALL_Z, PUSH_S, loadModel } from "./sim.js";

export const MAX_BOX_KG = 5;
const LEGS_AND_WAIST = 15; // joints 0 to 14; the arms follow
const DROP_TILT_COS = Math.cos(Math.PI / 4); // leaning 45 degrees, it no longer recovers
const BOX_QPOS = 7 + 29; // where the box's own position starts
const EMPTY_KG = 0.001; // MuJoCo needs a positive mass

/** Decode float16 weights. */
function halfFloats(buffer, at, n) {
  const half = new Uint16Array(buffer, at, n);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const h = half[i];
    const exponent = (h >> 10) & 31;
    const fraction = h & 1023;
    const size = exponent ? 2 ** (exponent - 15) * (1 + fraction / 1024) : (fraction / 1024) * 2 ** -14;
    out[i] = h & 0x8000 ? -size : size;
  }
  return out;
}

export class G1CarrySim {
  constructor(mj, xml, meta, buffer) {
    this.mj = mj;
    this.cfg = meta.config;
    this.model = loadModel(mj, xml, meta, buffer);
    this.data = new mj.MjData(this.model);
    this.scratch = new mj.MjData(this.model); // mj_setConst overwrites the state it is given
    this.layers = meta.net.map(({ shape, weight, bias }) => ({
      weight: halfFloats(buffer, weight, shape[0] * shape[1]),
      bias: new Float32Array(buffer, bias, shape[0]),
    }));
    const body = mj.mjtObj.mjOBJ_BODY.value;
    this.torso = mj.mj_name2id(this.model, body, "torso_link");
    this.box = mj.mj_name2id(this.model, body, "box");
    this.boxGeom = this.model.body_geomadr[this.box];
    this.leftHand = mj.mj_name2id(this.model, body, "left_wrist_yaw_link");
    this.unitInertia = Array.from(this.model.body_inertia.slice(this.box * 3, this.box * 3 + 3)); // of 1 kg
    this.command = [0.5, 0, 0]; // forward m/s, sideways m/s, turn rad/s
    this.setBox(3);
    this.reset();
  }

  /** Change the weight of the box, also while walking. The policy is not told. */
  setBox(kg) {
    this.boxKg = kg;
    const mass = Math.max(kg, EMPTY_KG);
    this.model.body_mass[this.box] = mass;
    for (let i = 0; i < 3; i++) this.model.body_inertia[this.box * 3 + i] = mass * this.unitInertia[i];
    this.mj.mj_setConst(this.model, this.scratch);
  }

  /** Stand the robot up again. `noise` is added to the 15 leg and waist joint angles (radians). */
  reset(noise = null) {
    this.mj.mj_resetData(this.model, this.data);
    const { qpos, ctrl } = this.data;
    qpos[2] = this.cfg.start_height;
    this.cfg.default_angles.forEach((q, i) => {
      const arm = this.cfg.arm_pose[i - LEGS_AND_WAIST];
      ctrl[i] = arm ?? q;
      qpos[7 + i] = arm ?? q + (noise ? noise[i] : 0);
    });
    this.action = new Float32Array(29);
    this.history = null;
    this.steps = 0;
    this.pushLeft = 0;
    this.force = [0, 0];
    this.fallen = false;
    this.dropped = false;
    this.boxContacts(0);
    this.mj.mj_forward(this.model, this.data);
    this.placeBox();
  }

  /** Put the box between the hands, wherever the arms are. */
  placeBox() {
    const { qpos, xpos, xmat, xquat } = this.data;
    const h = this.leftHand;
    const at = this.cfg.box_in_left_hand;
    for (let r = 0; r < 3; r++) {
      let p = xpos[h * 3 + r];
      for (let c = 0; c < 3; c++) p += xmat[h * 9 + r * 3 + c] * at[c];
      qpos[BOX_QPOS + r] = p;
    }
    for (let i = 0; i < 4; i++) qpos[BOX_QPOS + 3 + i] = xquat[h * 4 + i];
    this.mj.mj_forward(this.model, this.data);
  }

  /** 1: the box touches the floor and the robot. 0: it touches nothing, as while it is held. */
  boxContacts(on) {
    const { model } = this;
    model.geom_contype[this.boxGeom] = model.geom_conaffinity[this.boxGeom] = on;
    model.body_contype[this.box] = model.body_conaffinity[this.box] = on;
  }

  /** Open the hands: the box becomes a loose object and the arms go back to rest. */
  drop() {
    this.dropped = true;
    this.data.eq_active.fill(0);
    this.boxContacts(1);
    for (let i = LEGS_AND_WAIST; i < 29; i++) this.data.ctrl[i] = this.cfg.default_angles[i];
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

  /** One physics step (2 ms); every tenth one first runs the policy. */
  step() {
    const { data } = this;
    if (this.steps % this.cfg.control_decimation === 0) this.control();
    const on = this.pushLeft > 0;
    data.xfrc_applied[this.torso * 6] = on ? this.force[0] : 0;
    data.xfrc_applied[this.torso * 6 + 1] = on ? this.force[1] : 0;
    if (on) this.pushLeft--;
    this.mj.mj_step(this.model, data);
    this.steps++;
    if (data.qpos[2] < FALL_Z) this.fallen = true;
    const [x, y] = [data.qpos[4], data.qpos[5]];
    const upright = 1 - 2 * (x * x + y * y); // cosine of the lean
    if (!this.dropped && (this.fallen || upright < DROP_TILT_COS)) this.drop();
  }

  /** Six signals, each with its last five values, oldest first. */
  observe() {
    const q = this.data.qpos;
    const v = this.data.qvel;
    const [w, x, y, z] = [q[3], q[4], q[5], q[6]];
    const now = [
      [v[3], v[4], v[5]],
      [-2 * (x * z - w * y), -2 * (y * z + w * x), 2 * (x * x + y * y) - 1],
      this.cfg.default_angles.map((d, i) => (i < LEGS_AND_WAIST ? q[7 + i] - d : 0)),
      this.cfg.default_angles.map((_, i) => (i < LEGS_AND_WAIST ? v[6 + i] : 0)),
      Array.from(this.action),
      this.command,
    ];
    if (!this.history) this.history = now.map((s) => Array(this.cfg.history).fill([...s]));
    else this.history.forEach((past, i) => { past.shift(); past.push([...now[i]]); });
    return Float32Array.from(this.history.flat(2));
  }

  control() {
    let x = this.observe();
    this.layers.forEach(({ weight, bias }, n) => {
      const out = new Float32Array(bias.length);
      for (let r = 0; r < out.length; r++) {
        let s = bias[r];
        const row = r * x.length;
        for (let k = 0; k < x.length; k++) s += weight[row + k] * x[k];
        out[r] = n === this.layers.length - 1 || s > 0 ? s : Math.expm1(s); // ELU between layers
      }
      x = out;
    });
    this.action = x;
    const { ctrl } = this.data;
    for (let i = 0; i < LEGS_AND_WAIST; i++) {
      ctrl[i] = this.cfg.default_angles[i] + this.cfg.action_scale[i] * x[i];
    }
  }
}
