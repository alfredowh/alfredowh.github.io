#!/usr/bin/env python3
"""Export the carrying part of the G1 demo (assets/g1/carry.*) from the hmnd locomotion project.

Writes
    carry.xml   the 29-joint G1 with a 1 kg box in both hands, as in hmnd's acceptance test
    carry.bin   decimated meshes (uint16, quantised) and the policy's weights (float16)
    carry.json  where everything is in carry.bin, plus default pose, holding pose and action scale

Usage, from hmnd/locomotion (its environment has MuJoCo, the robot model and onnx):
    uv run --with trimesh --with fast-simplification python \
        PATH/TO/this/scripts/export_g1_carry.py PATH/TO/policy.onnx
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

import fast_simplification
import mujoco
import numpy as np
import onnx
import trimesh
from mjlab.asset_zoo.robots.unitree_g1.g1_constants import G1_XML
from onnx import numpy_helper

from hmnd_locomotion.acceptance.policies import OnnxPolicy
from hmnd_locomotion.acceptance.robot import build_spec
from hmnd_locomotion.hold import HOLD_KD, HOLD_KP, PALM_X_M, HeldBox, arm_pose

OUT = Path(__file__).resolve().parent.parent / "assets" / "g1"
MAX_FACES = 1600
MAX_FACES_FOR = {"torso_link": 6000, "pelvis": 3000, "pelvis_contour_link": 3000}
TERMS = ["base_ang_vel", "projected_gravity", "joint_pos", "joint_vel", "actions", "command"]


def add_loose_box(spec: mujoco.MjSpec, load: HeldBox) -> None:
    """Hold a free box with one weld per hand, so that the page can let go of it.

    hmnd's test hangs the same box on the left hand, which cannot be undone while running.
    """
    box = spec.worldbody.add_body(name="box", pos=[0.3, 0, 1])
    box.add_freejoint()
    box.add_geom(
        name="box",
        type=mujoco.mjtGeom.mjGEOM_BOX,
        size=load.half_size,
        mass=0,
        contype=0,  # carry.js switches contacts on when the box is dropped
        conaffinity=0,
        group=1,
    )
    x, y, z = (2 * s for s in load.half_size)
    box.explicitinertial = True
    box.mass, box.ipos = load.mass_kg, [0, 0, 0]
    box.inertia = [load.mass_kg / 12 * v for v in (y * y + z * z, x * x + z * z, x * x + y * y)]
    for side, sign in (("left", -1), ("right", 1)):
        weld = spec.add_equality(name=f"{side}_hand", type=mujoco.mjtEq.mjEQ_WELD)
        weld.objtype = mujoco.mjtObj.mjOBJ_BODY
        weld.name1, weld.name2 = f"{side}_wrist_yaw_link", "box"
        weld.data = [0, 0, 0, PALM_X_M, sign * load.palm_to_centre_m, 0, 1, 0, 0, 0, 1]
        if side == "left":
            weld.solref = [0.005, 1]  # nearly rigid, like in the test


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("policy", type=Path)
    path = ap.parse_args().policy
    policy = OnnxPolicy(path)
    if policy._terms != TERMS or set(policy._lengths) != {5}:
        raise SystemExit("js/g1/carry.js expects these signals with 5 steps of history: " + str(TERMS))
    if policy.drives_arms:
        raise SystemExit("js/g1/carry.js expects a policy trained with held arms, for legs and waist only")

    blob = bytearray()

    def put(array: np.ndarray) -> int:
        blob.extend(b"\0" * (-len(blob) % 4))
        offset = len(blob)
        blob.extend(array.tobytes())
        return offset

    box = HeldBox(mass_kg=1.0)
    kp, kd = policy.kp.copy(), policy.kd.copy()
    kp[-14:], kd[-14:] = HOLD_KP, HOLD_KD  # the arms only hold, the policy walks
    spec = build_spec(kp, kd)
    add_loose_box(spec, box)
    for geom in spec.geoms:
        if re.fullmatch(r".*_foot\d_collision", geom.name):
            geom.friction[0] = 0.8  # the nominal floor of the acceptance test
        if geom.group == 2:
            geom.group = 1  # the demo draws group 1
    meshes = []
    for mesh in spec.meshes:
        whole = trimesh.load(Path(G1_XML).parent / "assets" / mesh.file, force="mesh")
        verts, faces = np.asarray(whole.vertices, np.float32), np.asarray(whole.faces, np.uint32)
        limit = MAX_FACES_FOR.get(mesh.name, MAX_FACES)
        if len(faces) > limit:
            verts, faces = fast_simplification.simplify(verts, faces, target_count=limit, agg=3)
            verts, faces = np.asarray(verts, np.float32), np.asarray(faces, np.uint32)
        if len(verts) > 65535:
            raise SystemExit(f"{mesh.name}: too many vertices for uint16 indices")
        lo, size = verts.min(0), np.ptp(verts, axis=0)
        meshes.append(
            {
                "file": mesh.file,
                "lo": [float(x) for x in lo],
                "size": [float(x) for x in size],
                "nv": len(verts),
                "nf": len(faces),
                "v": put(np.round((verts - lo) / size * 65535).astype("<u2")),
                "f": put(faces.astype("<u2")),
            }
        )
    spec.compile()
    (OUT / "carry.xml").write_text(spec.to_xml().replace(' meshdir="assets/"', ""), encoding="utf-8")

    arrays = {i.name: numpy_helper.to_array(i) for i in onnx.load(path).graph.initializer}
    layers = [k.removesuffix(".weight") for k in arrays if k.endswith(".weight")]
    mean = arrays["obs_normalizer._mean"]
    std = next(v for k, v in arrays.items() if v.shape == mean.shape and "mean" not in k)
    # Fold the input scaling into the first layer, so the page only runs plain layers.
    first = layers[0]
    weight = arrays[f"{first}.weight"] / std
    arrays[f"{first}.bias"] = arrays[f"{first}.bias"] - weight @ mean[0]
    arrays[f"{first}.weight"] = weight
    net = [
        {
            "shape": list(arrays[f"{name}.weight"].shape),
            "weight": put(arrays[f"{name}.weight"].astype("<f2")),
            "bias": put(arrays[f"{name}.bias"].astype("<f4")),
        }
        for name in layers
    ]
    config = {
        "simulation_dt": 0.002,
        "control_decimation": 10,
        "history": 5,
        "default_angles": policy.default_q.tolist(),
        "action_scale": policy._scale.tolist(),
        "arm_pose": arm_pose(box.width_m, box.forward_m, box.centre_z_m).tolist(),
        "box_in_left_hand": [PALM_X_M, -box.palm_to_centre_m, 0],
        "start_height": 0.79,
    }
    text = json.dumps({"config": config, "net": net, "meshes": meshes})
    (OUT / "carry.json").write_text(text, encoding="utf-8")
    (OUT / "carry.bin").write_bytes(blob)
    print(f"{len(meshes)} meshes, {sum(m['nf'] for m in meshes)} triangles, {len(blob) / 1e3:.0f} kB")


if __name__ == "__main__":
    main()
