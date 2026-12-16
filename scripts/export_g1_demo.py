#!/usr/bin/env python3
"""Export the in-browser G1 demo's assets (assets/g1/) from Unitree's unitree_rl_gym.

Writes
    scene.xml   the 12-DoF G1 (legs actuated, upper body fixed) on a flat floor, physics unchanged
    g1.bin      decimated meshes (uint16, quantised to each mesh's bounds) and the policy's weights
    g1.json     where everything is in g1.bin, plus the controller constants of deploy/configs/g1.yaml

Nothing is trained here: the walking policy is Unitree's pretrained deploy/pre_train/g1/motion.pt.

Usage:
    uv run --no-project --python 3.12 --with torch --with numpy --with pyyaml --with trimesh \
        --with fast-simplification python scripts/export_g1_demo.py PATH/TO/unitree_rl_gym
"""

from __future__ import annotations

import argparse
import json
import shutil
import xml.etree.ElementTree as ET
from pathlib import Path

import fast_simplification
import numpy as np
import torch
import trimesh
import yaml

OUT = Path(__file__).resolve().parent.parent / "assets" / "g1"
MAX_FACES = 2400
# The torso and the hands carry most of the visible shape.
MAX_FACES_FOR = {"torso_link_23dof_rev_1_0": 7000, "pelvis": 4000, "pelvis_contour_link": 4000}


def decimate(path: Path, max_faces: int) -> tuple[np.ndarray, np.ndarray]:
    mesh = trimesh.load(path, force="mesh")  # merges the STL's duplicate vertices
    verts, faces = np.asarray(mesh.vertices, np.float32), np.asarray(mesh.faces, np.uint32)
    if len(faces) > max_faces:
        verts, faces = fast_simplification.simplify(verts, faces, target_count=max_faces, agg=3)
    return np.asarray(verts, np.float32), np.asarray(faces, np.uint32)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("gym", type=Path, help="checkout of unitreerobotics/unitree_rl_gym")
    gym = ap.parse_args().gym
    desc = gym / "resources/robots/g1_description"
    OUT.mkdir(parents=True, exist_ok=True)

    blob = bytearray()

    def put(array: np.ndarray) -> int:
        blob.extend(b"\0" * (-len(blob) % 4))
        offset = len(blob)
        blob.extend(array.tobytes())
        return offset

    tree = ET.parse(desc / "g1_12dof.xml")
    root = tree.getroot()
    root.find("compiler").attrib.pop("meshdir")
    root.insert(1, ET.Element("option", timestep="0.002"))
    root.find("worldbody").insert(
        0, ET.Element("geom", name="floor", type="plane", size="0 0 0.05")
    )

    meshes = []
    for el in root.find("asset").findall("mesh"):
        name = el.get("name")
        verts, faces = decimate(desc / "meshes" / el.get("file"), MAX_FACES_FOR.get(name, MAX_FACES))
        if len(verts) > 65535:
            raise SystemExit(f"{name}: too many vertices for uint16 indices")
        lo, size = verts.min(0), np.ptp(verts, axis=0)
        quantised = np.round((verts - lo) / size * 65535).astype("<u2")
        meshes.append(
            {
                "file": el.get("file"),
                "lo": [float(x) for x in lo],
                "size": [float(x) for x in size],
                "nv": len(verts),
                "nf": len(faces),
                "v": put(quantised),
                "f": put(faces.astype("<u2")),
            }
        )
    tree.write(OUT / "scene.xml", encoding="utf-8")

    state = torch.jit.load(str(gym / "deploy/pre_train/g1/motion.pt"), map_location="cpu").state_dict()
    weights = {
        name: {"shape": list(t.shape), "at": put(t.numpy().astype("<f4"))}
        for name, t in state.items()
        if name not in ("hidden_state", "cell_state")
    }

    cfg = yaml.safe_load((gym / "deploy/deploy_mujoco/configs/g1.yaml").read_text(encoding="utf-8"))
    keep = ("simulation_dt", "control_decimation", "kps", "kds", "default_angles", "ang_vel_scale",
            "dof_pos_scale", "dof_vel_scale", "action_scale", "cmd_scale", "num_actions", "num_obs")
    (OUT / "g1.json").write_text(
        json.dumps({"config": {k: cfg[k] for k in keep}, "weights": weights, "meshes": meshes}),
        encoding="utf-8",
    )
    (OUT / "g1.bin").write_bytes(blob)
    shutil.copy(gym / "LICENSE", OUT / "LICENSE-unitree.txt")
    print(f"{len(meshes)} meshes, {sum(m['nf'] for m in meshes)} triangles, {len(blob) / 1e3:.0f} kB")


if __name__ == "__main__":
    main()
