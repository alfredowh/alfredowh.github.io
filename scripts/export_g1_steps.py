#!/usr/bin/env python3
"""Export the stepping part of the G1 demo (assets/g1/steps.*) from the hmnd locomotion project.

Writes
    steps.xml   the 29-joint G1 and three platforms, as in hmnd's acceptance test
    steps.bin   the weights of ETH Zurich's two networks (float16)
    steps.json  where everything is in steps.bin, plus default pose and joint order
The meshes are those of carry.bin, so run export_g1_carry.py first.

Usage, from hmnd/locomotion:
    uv run python PATH/TO/this/scripts/export_g1_steps.py
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import mujoco

from hmnd_locomotion.acceptance.policies import EthFoothold29
from hmnd_locomotion.acceptance.robot import PLATFORM_LENGTH_M, PLATFORM_START_M, build_spec

OUT = Path(__file__).resolve().parent.parent / "assets" / "g1"
PLATFORMS = 3
GAP_M = 2.5  # floor between two platforms
HALF_WIDTH_M = 1.5
HALF_THICKNESS_M = 0.25  # the rest of it is below the floor


def main() -> None:
    policy = EthFoothold29()
    spec = build_spec(policy.kp, policy.kd)
    for i in range(PLATFORMS):
        # A mocap body, so that the page can move it while the simulation runs.
        body = spec.worldbody.add_body(name=f"platform{i}", mocap=True, pos=[0, 0, -1])
        body.add_geom(
            name=f"platform{i}",
            type=mujoco.mjtGeom.mjGEOM_BOX,
            size=[PLATFORM_LENGTH_M / 2, HALF_WIDTH_M, HALF_THICKNESS_M],
            group=1,
        )
    for geom in spec.geoms:
        if re.fullmatch(r".*_foot\d_collision", geom.name):
            geom.friction[0] = 0.8  # the nominal floor of the acceptance test
        if geom.group == 2:
            geom.group = 1  # the demo draws group 1
    known = json.loads((OUT / "carry.json").read_text(encoding="utf-8"))["meshes"]
    missing = {m.file for m in spec.meshes} - {m["file"] for m in known}
    if missing:
        raise SystemExit(f"not in carry.bin: {sorted(missing)}")
    spec.compile()
    text = spec.to_xml().replace(' meshdir="assets/"', "")
    (OUT / "steps.xml").write_text(text, encoding="utf-8")

    blob = bytearray()

    def put(tensor) -> dict:
        array = tensor.detach().numpy()
        offset = len(blob)
        blob.extend(array.astype("<f2").tobytes())
        blob.extend(b"\0" * (-len(blob) % 4))
        return {"at": offset, "shape": list(array.shape)}

    actor = policy._net.state_dict()
    foot = policy._foot_net.state_dict()
    config = {
        "simulation_dt": 0.002,
        "control_decimation": 10,
        "default_angles": policy.default_q.tolist(),
        "joint_order": policy._MAP.tolist(),
        "action_scale": 0.25,
        "start_height": 0.79,
        "first_step": PLATFORM_START_M,
        "platform_length": PLATFORM_LENGTH_M,
        "platform_gap": GAP_M,
        "half_width": HALF_WIDTH_M,
        "half_thickness": HALF_THICKNESS_M,
        "foot_mean": foot["in_mean"].tolist(),
        "foot_std": foot["in_std"].tolist(),
    }
    weights = {
        "actor": {k: put(v) for k, v in actor.items()},
        "foot": {k.removeprefix("model.net."): put(v) for k, v in foot.items() if "net." in k},
    }
    (OUT / "steps.json").write_text(json.dumps({"config": config, "weights": weights}), "utf-8")
    (OUT / "steps.bin").write_bytes(blob)
    print(f"{len(blob) / 1e3:.0f} kB of weights")


if __name__ == "__main__":
    main()
