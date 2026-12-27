# alfredowh.github.io

Personal portfolio site — plain HTML/CSS/JS, no build step. Deploys for free
via GitHub Pages once pushed to a repo named `alfredowh.github.io`.

## Structure

- `index.html` — home page: the Botville game on top (loads on tap on phones; full-screen icon opens
  `/botville/`), headline card, three-step overview, five main projects (thesis, ANTS, cable insertion, GRAFT, Botville), the G1 push demo, a compact
  list of the others, skills
- `projects.html` — full project grid with filters (`data-cat` on each card, `data-filters` on the bar)
- `demos.html` — G1 push test, Botville and the splat scan in one place
- `about.html` — short introduction, what I do, skills (the work experience timeline stays hidden)
- `projects/*.html` — one page per project; each starts with a **My role / Result / Limits** box
  (`<dl class="rrl">`)
- `css/style.css` — shared styles (light/dark mode via `prefers-color-scheme`). The block at the end
  ("Redesign") sets the current look and overrides the rules above it. System fonts only, no font services
- `_mockups/` — design mockups, not part of the site
- `js/main.js` — mobile nav toggle, card clips that play only while visible, loader of the G1 demo
- `js/framework.js` — home page: physical AI framework map and loop (projects and their parts are listed at the top)
- `js/g1/` — the G1 demo: `sim.js` (physics and Unitree's policy, no DOM), `carry.js` (the same for my policy with a box), `steps.js` (the same for ETH Zurich's stepping policy), `demo.js` (3D view, controls)
- `js/vendor/` — MuJoCo 4.1.0 (Apache-2.0) and a tree-shaken three.js 0.187.0 (MIT)
- `assets/g1/` — the demo's model, policy weights, WebAssembly and measured push results
- `assets/clips/` — short silent loops for the cards (`<name>.mp4` with a `<name>.jpg` poster)
- `assets/images/projects/<slug>/` — drop screenshots/plots here per project
- `assets/cv/` — drop an exported CV PDF here (linked from the hero "Download CV" button)

## Still TODO before publishing

- Add real images to `assets/images/projects/<slug>/` and reference them in
  each project page's `.gallery-grid` (replace the dashed placeholder slots)
- Fill in the `TBD` evaluation numbers and the Notes placeholder blocks
- Add a profile photo at `assets/images/profile.jpg` if desired
- Add a LinkedIn URL (currently marked `<!-- TODO -->` in `index.html`)
- Drop a CV PDF into `assets/cv/`

## Regenerating clips and the G1 demo

| What | Command |
|---|---|
| Card clips | `python scripts/build_clips.py` (needs ffmpeg) |
| G1 model and policy | see the docstring of `scripts/export_g1_demo.py` (needs a checkout of `unitree_rl_gym`) |
| Push results | `node scripts/measure_g1_push.mjs`, then update the table in `projects/g1-push.html` |
| Carrying policy | see the docstring of `scripts/export_g1_carry.py` (needs the hmnd project) |
| Stepping policy | see the docstring of `scripts/export_g1_steps.py` (needs the hmnd project and `carry.bin`) |
| Stepping results | `node scripts/measure_g1_steps.mjs`, then update the numbers in `projects/g1-push.html` |
| Carrying results | `node scripts/measure_g1_carry.mjs`, then update the numbers in `projects/g1-push.html` |

## Local preview

Serve the folder; the G1 demo does not start from a file opened directly:

```
python -m http.server
```

## Publish to GitHub Pages

1. Create a new GitHub repo named exactly `alfredowh.github.io`
2. From this folder: `git init`, `git add .`, `git commit -m "Initial site"`
3. `git remote add origin https://github.com/alfredowh/alfredowh.github.io.git`
4. `git push -u origin main`
5. Site will be live at `https://alfredowh.github.io` within a minute or two
   (Settings → Pages should already show it enabled by default for this repo name)
