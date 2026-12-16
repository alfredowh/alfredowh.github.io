// Load the G1 demo's simulation (js/g1/sim.js) in Node, from the files the site serves.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const site = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, site));
// The site has no package.json, so Node would not know these .js files are ES modules.
const importJs = (path) =>
  import(`data:text/javascript;base64,${read(path).toString("base64")}`);

export async function loadSim() {
  const { G1Sim, PUSH_S } = await importJs("js/g1/sim.js");
  const source = read("js/vendor/mujoco.js").toString("utf-8");
  const url = JSON.stringify(new URL("js/vendor/mujoco.js", site).href);
  const patched = source.replaceAll("import.meta.url", url);
  const { default: loadMujoco } = await import(
    `data:text/javascript;base64,${Buffer.from(patched).toString("base64")}`
  );
  const mj = await loadMujoco({ wasmBinary: gunzipSync(read("assets/g1/mujoco.wasm.gz")) });
  const bin = read("assets/g1/g1.bin");
  const buffer = bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength);
  const meta = JSON.parse(read("assets/g1/g1.json").toString("utf-8"));
  return { sim: new G1Sim(mj, read("assets/g1/scene.xml").toString("utf-8"), meta, buffer), PUSH_S };
}
