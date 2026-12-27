#!/usr/bin/env python3
"""Cut the short silent card clips (assets/clips/<name>.mp4 and its poster .jpg) with ffmpeg.

The sources are the longer recordings of the project pages. g1-push.mp4, botville.mp4 and graft.mp4
are not cut here: they were recorded frame by frame from the demo (js/g1/demo.js), the game and the GRAFT
simulation, and only get their posters.

Usage:
    python scripts/build_clips.py            # all clips
    python scripts/build_clips.py hurobo ants
"""

from __future__ import annotations

import argparse
import subprocess
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent
PROJECTS = SITE / "assets" / "images" / "projects"
OUT = SITE / "assets" / "clips"


def clips() -> dict[str, tuple[str, str]]:
    """name -> (source, ffmpeg filter graph ending in [v])"""

    hurobo = (
        "[0:v]fps=25,split[l][r];[l]crop=200:214:50:24[h];[r]crop=180:214:490:24[b];"
        "[h][b]hstack,scale=720:-2:flags=lanczos,setsar=1[v]"
    )
    return {
        "hurobo": ("hurobo/dataset_replay_synchronised.gif", hurobo),
        "ants": ("ants/demo_robot.gif", "[0:v]fps=25,crop=420:236:0:24,scale=640:360:flags=lanczos,setsar=1[v]"),
        "gaussian-splat": (
            "gaussian-splat-scan/scene_orbit.gif",
            "[0:v]setpts=2.6*PTS,crop=480:270:0:20,minterpolate=fps=25:mi_mode=mci,"
            "scale=640:360:flags=lanczos,setsar=1[v]",
        ),
        "cable-insertion": (
            "cable-insertion/real-sync.mp4",
            "[0:v]trim=0:15,setpts=(PTS-STARTPTS)/1.5,crop=720:405:0:168,scale=720:404:flags=lanczos,"
            "setsar=1,fps=30[v]",
        ),
    }


def ffmpeg(*args: str) -> None:
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("names", nargs="*", help="clips to build (default: all)")
    args = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    todo = clips()
    for name in args.names or [*todo, "g1-push", "botville", "graft"]:
        target = OUT / f"{name}.mp4"
        if name in todo:
            source, graph = todo[name]
            ffmpeg("-i", str(PROJECTS / source), "-filter_complex", graph, "-map", "[v]", "-an",
                   "-c:v", "libx264", "-preset", "slow", "-crf", "25", "-pix_fmt", "yuv420p",
                   "-movflags", "+faststart", str(target))
        ffmpeg("-i", str(target), "-frames:v", "1", "-q:v", "4", str(target.with_suffix(".jpg")))
        print(f"{name}: {target.stat().st_size / 1e3:.0f} kB")


if __name__ == "__main__":
    main()
