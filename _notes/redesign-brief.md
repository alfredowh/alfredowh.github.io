# Portfolio redesign brief

Status: built in December 2026 with the defaults below (see "Decisions"). Kept as the record of why.

Note: this repo is public. Keep confidential results and private notes out of this file.

## Goal

Make the site more interesting. Each project gets the format that shows it best.

| Format | Use when | Candidates |
|---|---|---|
| Evidence | The result is the highlight | Sim2real thesis, radar-camera fusion, ANTS |
| Pipeline story | The system design is the highlight | GRAFT (failure, recovery, test in twin, replay), hurobo (human video to robot) |
| Interactive | There is something worth playing with | Humanoid G1, Gaussian splats |

## Page structure (proposal)

1. First screen: one line on who I am, plus a G1 or splat visual. Short video first; 3D loads only on click.
2. Three flagships, one per format. Proposed: thesis, GRAFT, G1.
3. All other projects in a compact list.

## Agreed features

- Short silent looping videos on project cards.
- A "My role / Result / Limits" box on every project page.

Not selected for now: availability and CV download, visitor tracking.

## Clips needed

Target: 5-10 s, silent, looping, one behaviour per clip. Paths are under `assets/images/projects/`.
Existing files were found by name only and have not been watched, so check each one.

| Card | Clip wanted | Existing candidates | To do |
|---|---|---|---|
| GRAFT | Failure, then successful replay, labelled as simulation | `graft/recovery.mp4` (also `task_bowl.mp4`, `task_pack.mp4`) | Trim, add label |
| hurobo | Human video beside robot rollout | `hurobo/generated_clip_{0,1,2}_stacked.gif`, `hurobo/dataset_replay_synchronised.gif` | Check which shows the comparison; convert to MP4 |
| ANTS | Robot performing the task, labelled as simulation | `ants/studio/demo_video.mp4`, `ants/sync-human-robot.gif` | Pick and trim |
| G1 | Walk or push recovery | `botville/gameplay.mp4`, `botville/takeover-keys.gif` | Check it shows this; otherwise record |
| Gaussian splat | Short camera orbit | `gaussian-splat-scan/scene_orbit.gif`, `bowl_plate_orbit.gif` | Convert to MP4 |
| Sim2real thesis | No footage. Diagrams only | | |

## Decisions

- Flagships: thesis, GRAFT, G1 (Botville and the push test).
- Thesis: method and diagrams only, no numbers.
- G1: watch and push, on the first screen and on `projects/g1-push.html`. Driving is left to Botville.
- Clips: cut by `scripts/build_clips.py`. The Botville clips show neither walking nor a push,
  so the G1 clip was recorded from the new demo.

## Open questions (as they were before building)

- Thesis: `projects/sim2real-vla.html` says results are deliberately not shown. A later idea was to show numbers and diagrams. Confirm with Schaeffler before adding any number or result chart, including in this repo.
- G1 interaction: watch a policy, push the robot, or drive it? Suggested start: watch and push.
- Which three projects are the flagships?

## References

- https://mobile-aloha.github.io (shows failures openly)
- https://diffusion-policy.cs.columbia.edu (labelled rollouts, one headline number)
- https://kzakka.com (short positioning)
- https://brittanychiang.com (experience then projects)
- https://ciechanow.ski (interactive figures that explain)
- https://bruno-simon.com (playful extreme)
