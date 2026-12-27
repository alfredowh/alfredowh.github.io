#!/usr/bin/env python3
"""Cut the short silent card clips (assets/clips/<name>.mp4 and its poster .jpg) with ffmpeg.

The sources are the longer recordings of the project pages. g1-push.mp4 is not cut here: it was
recorded frame by frame from the demo itself (js/g1/demo.js), and only gets its poster.

Usage:
    python scripts/build_clips.py            # all clips
    python scripts/build_clips.py graft ants
    python scripts/build_clips.py --font /path/to/bold.ttf
"""

from __future__ import annotations

import argparse
import subprocess
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent
PROJECTS = SITE / "assets" / "images" / "projects"
OUT = SITE / "assets" / "clips"
FONT = "/usr/share/fonts/truetype/lato/Lato-Bold.ttf"


def text(words: str, x: int, y: int, box: str | None = None) -> str:
    font = FONT.replace(":", r"\:")
    words = words.replace(":", r"\:")
    drawn = f"drawtext=fontfile='{font}':text='{words}':fontsize=19:fontcolor=white:x={x}:y={y}"
    return f"{drawn}:box=1:boxcolor={box}@0.95:boxborderw=8" if box else drawn


def clips() -> dict[str, tuple[str, str]]:
    """name -> (source, ffmpeg filter graph ending in [v])"""

    def part(start: float, end: float, speed: float, crop: str, label: str, colour: str) -> str:
        return (
            f"[0:v]trim={start}:{end},setpts=(PTS-STARTPTS)/{speed},crop={crop},scale=640:360,"
            f"setsar=1,fps=30,{text(label, 16, 16, colour)}"
        )

    graft = ";".join(
        [
            part(6.2, 8.8, 1, "692:389:14:200", "1  A box it never saw: the policy fails", "0xB42318") + "[a]",
            part(27, 31.8, 1.9, "620:348:48:318", "2  A recovery is tried in a digital twin", "0x0E7490") + "[b]",
            part(34.1, 38.9, 1.6, "640:360:38:312", "3  The robot runs it and succeeds", "0x15803D")
            + ",tpad=stop_mode=clone:stop_duration=0.7[c]",
            "[a][b][c]concat=n=3:v=1[v]",
        ]
    )
    hurobo = (
        "[0:v]fps=25,split[l][r];[l]crop=330:258:22:0[h];[r]crop=250:258:465:0[b];"
        "[h][b]hstack,scale=640:-2,setsar=1,pad=640:360:0:oh-ih:color=0x14161a,"
        f"{text('Human video', 14, 22)},{text('Robot replay', 378, 22)}[v]"
    )
    return {
        "graft": ("graft/recovery.mp4", graft),
        "hurobo": ("hurobo/dataset_replay_synchronised.gif", hurobo),
        "ants": ("ants/demo_robot.gif", "[0:v]fps=25,crop=420:236:0:24,scale=640:360:flags=lanczos,setsar=1[v]"),
        "gaussian-splat": (
            "gaussian-splat-scan/scene_orbit.gif",
            "[0:v]setpts=2.6*PTS,crop=480:270:0:20,minterpolate=fps=25:mi_mode=mci,"
            "scale=640:360:flags=lanczos,setsar=1[v]",
        ),
        "botville": (
            "botville/gameplay.mp4",
            "[0:v]trim=5:15,setpts=PTS-STARTPTS,crop=712:400:240:84,scale=640:360:flags=lanczos,setsar=1[v]",
        ),
        "cable-insertion": (
            "cable-insertion/real-sync.mp4",
            "[0:v]trim=0:15,setpts=(PTS-STARTPTS)/1.5,crop=720:405:0:125,scale=640:360:flags=lanczos,"
            "setsar=1,fps=30[v]",
        ),
    }


def ffmpeg(*args: str) -> None:
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


def main() -> None:
    global FONT
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("names", nargs="*", help="clips to build (default: all)")
    ap.add_argument("--font", default=FONT, help="bold TrueType font for the labels")
    args = ap.parse_args()
    FONT = args.font
    OUT.mkdir(parents=True, exist_ok=True)
    todo = clips()
    for name in args.names or [*todo, "g1-push"]:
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
