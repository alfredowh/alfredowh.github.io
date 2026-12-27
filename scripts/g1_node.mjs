// Load the G1 demo's simulation (js/g1/sim.js) in Node, from the files the site serves.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const site = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, site));
// The site has no package.json, so Node would not know these .js files are ES modules.
const importJs = (path) =>
  import(`data:text/javascript;base64,${read(path).toString("base64")}`);

async function loadMj() {
  const source = read("js/vendor/mujoco.js").toString("utf-8");
  const url = JSON.stringify(new URL("js/vendor/mujoco.js", site).href);
  const patched = source.replaceAll("import.meta.url", url);
  const { default: loadMujoco } = await import(
    `data:text/javascript;base64,${Buffer.from(patched).toString("base64")}`
  );
  return loadMujoco({ wasmBinary: gunzipSync(read("assets/g1/mujoco.wasm.gz")) });
}

/** The constructor arguments after the MuJoCo module: scene, description, binary data. */
function assets(scene, name) {
  const bin = read(`assets/g1/${name}.bin`);
  return [
    read(`assets/g1/${scene}.xml`).toString("utf-8"),
    JSON.parse(read(`assets/g1/${name}.json`).toString("utf-8")),
    bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength),
  ];
}

export async function loadSim() {
  const { G1Sim, PUSH_S } = await importJs("js/g1/sim.js");
  return { sim: new G1Sim(await loadMj(), ...assets("scene", "g1")), PUSH_S };
}

/** Import js/g1/<name>.js with its own imports inlined, because a data: URL has no relative paths. */
function inlined(name) {
  const source = read(`js/g1/${name}.js`).toString("utf-8")
    .replace(/from "\.\/(\w+)\.js"/g, (_, other) => `from ${JSON.stringify(inlined(other))}`);
  return `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
}

export async function loadCarrySim() {
  const { G1CarrySim } = await import(inlined("carry"));
  return new G1CarrySim(await loadMj(), ...assets("carry", "carry"));
}

export async function loadStepSim() {
  const { G1StepSim } = await import(inlined("steps"));
  const [xml, meta, buffer] = assets("steps", "steps");
  const [, { meshes }, meshBuffer] = assets("carry", "carry");
  return new G1StepSim(await loadMj(), xml, { ...meta, meshes, meshBuffer }, buffer);
}
