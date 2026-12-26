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

export async function loadCarrySim() {
  // carry.js imports sim.js by a relative path, which a data: URL cannot resolve.
  const sim = `data:text/javascript;base64,${read("js/g1/sim.js").toString("base64")}`;
  const source = read("js/g1/carry.js").toString("utf-8").replace('"./sim.js"', JSON.stringify(sim));
  const { G1CarrySim } = await import(
    `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
  );
  return new G1CarrySim(await loadMj(), ...assets("carry", "carry"));
}
