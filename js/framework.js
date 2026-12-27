/**
 * Home page: the physical AI framework map and its loop.
 * The loop walks through eight stops; each stop lights up one project on the map.
 * Pointing at a project or a part pauses it, choosing one stops it; the loop then shows its steps.
 */
{
  const STOP_MS = 3400;

  // Parts of the framework: title, subtitle, position in the 2000 x 905 drawing.
  const PARTS = {
    scene: ["Scene capture", "scan, measure, calibrate", 35, 107, 299, 150],
    prompt: ["Prompt", "text or human video", 35, 289, 299, 150],
    data: ["Data collection", "demos for a VLA", 35, 470, 299, 150],
    policy: ["Policy", "tested candidate", 35, 652, 299, 150],
    r2s: ["Real2Sim", "digital twin", 482, 107, 237, 150],
    code: ["Code policy", "LLM and robot skills", 827, 205, 241, 205],
    vla: ["VLA", "data and fine-tuning", 1080, 205, 223, 205],
    eval: ["Evaluation", "success rate", 482, 618, 254, 184],
    sim: ["Simulation", "runs and rehearses", 786, 618, 254, 184],
    adv: ["Adversarial testing", "hard cases", 1085, 618, 237, 184],
    op: ["Operator", "corrects or approves", 1614, 107, 351, 193],
    mon: ["Monitor", "detects the failure", 1614, 358, 351, 193],
    bt: ["Behavior tree", "policy and recoveries", 1614, 609, 351, 193],
  };

  const ARROWS = {
    capture: "M334 182H476", twin: "M720 182H798", prompt: "M334 364H798", data: "M334 545H406V364H798",
    run: "M916 434V612", attack: "M1085 710H1048", score: "M786 710H744", retry: "M677 618V497H851V442",
    accept: "M482 727H342", deploy: "M184 802V884H1789V810", watch: "M1789 609V559", alarm: "M1789 358V308",
    correct: "M1614 232H1364", recover: "M1322 727H1606",
  };

  const PROJECTS = {
    thesis: { name: "Master’s thesis", page: "sim2real-vla", image: "assets/images/projects/sim2real-vla/thumb.svg",
      parts: "scene data r2s vla sim eval policy op", arrows: "capture twin data run score accept correct",
      text: "Train a VLA policy in simulation, deploy it, and turn each real failure into a correction. Results are not public." },
    hurobo: { name: "hurobo", page: "hurobo", clip: "hurobo",
      parts: "scene data r2s vla sim eval policy", arrows: "capture twin data run score accept",
      text: "Phone videos of a human hand become robot demonstrations that train a VLA." },
    ants: { name: "ANTS", page: "ants", clip: "ants",
      parts: "scene prompt r2s code sim adv eval policy", arrows: "capture twin prompt run attack score retry accept",
      text: "Team project: one human video becomes a robot program, and an adversary searches for the cases that break it." },
    cable: { name: "Cable insertion", page: "cable-insertion", clip: "cable-insertion",
      parts: "scene r2s code sim mon op", arrows: "capture twin run alarm",
      text: "Hackathon team project: a twin of a real robot cell reads the layout from one photo, rehearses the pick, and the real arm replays it." },
    graft: { name: "GRAFT", page: "graft", clip: "graft",
      parts: "bt mon op r2s code sim eval", arrows: "watch alarm correct twin run score recover",
      text: "When the main policy fails, the robot writes a recovery, rehearses it in a digital twin and keeps it." },
    botville: { name: "Botville", page: "botville", clip: "botville",
      parts: "code sim eval mon op", arrows: "run score alarm",
      text: "A game-like front end to supervise a home humanoid and take over its hand." },
    splat: { name: "Splat scan", page: "gaussian-splat-scan", clip: "gaussian-splat",
      parts: "scene r2s", arrows: "capture",
      text: "A phone video becomes a photoreal 3D scene with true scale." },
  };

  // Stops of the loop: label, project, part on the map, position on the curve (0 to 1).
  const STOPS = [
    ["Scene capture", "splat", "scene", 0.13],
    ["Real2Sim", "hurobo", "r2s", 0.235],
    ["Policy generation", "ants", "code", 0.36],
    ["Test in simulation", "ants", "adv", 0.5],
    ["Behavior tree", "graft", "bt", 0.635],
    ["Monitor", "cable", "mon", 0.75],
    ["Operator", "botville", "op", 0.865],
    ["Learn from the failure", "thesis", "vla", 1],
  ];

  // The stop of the loop that each part of the map belongs to.
  const STOP_OF = { scene: 0, r2s: 1, prompt: 2, data: 2, code: 2, vla: 2, sim: 3, adv: 3, eval: 3, policy: 3, bt: 4, mon: 5, op: 6 };
  const mainStop = (project) => STOPS.findIndex((s) => s[1] === project);

  const has = (list, item) => list.split(" ").includes(item);
  const projectsWith = (key, item) => Object.keys(PROJECTS).filter((p) => has(PROJECTS[p][key], item)).join(" ");

  const wrap = (text, width) => text.split(" ").reduce((lines, word) => {
    const last = lines[lines.length - 1];
    if (last && (last + " " + word).length > width) lines.push(word);
    else lines[lines.length - 1] = (last + " " + word).trim();
    return lines;
  }, [""]);

  const partSvg = ([key, [title, sub, x, y, w, h]]) => {
    const a = wrap(title, w < 240 ? 12 : 16);
    const b = wrap(sub, w < 245 ? 14 : 19);
    const top = y + (h - a.length * 42 - b.length * 34) / 2 + 34;
    const cx = x + w / 2;
    return `<g class="fw-part" data-part="${key}" data-projects="${projectsWith("parts", key)}">
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="18"/>
      ${a.map((t, i) => `<text x="${cx}" y="${top + i * 42}" font-size="38" font-weight="600">${t}</text>`).join("")}
      ${b.map((t, i) => `<text class="sub" x="${cx}" y="${top + a.length * 42 + i * 34 - 4}" font-size="29">${t}</text>`).join("")}</g>`;
  };

  const mapSvg = () => `<svg viewBox="0 0 2000 905" role="img" aria-label="Physical AI framework: development on the left, shared modules in the middle, deployment on the right">
    <defs><marker id="fw-head" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="22" markerHeight="22" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L10 5L0 10z"/></marker>
    <marker id="fw-head-on" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="26" markerHeight="26" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L10 5L0 10z"/></marker></defs>
    <rect class="fw-dev" x="5" y="5" width="358" height="837" rx="32"/><rect class="fw-mid" x="448" y="5" width="908" height="837" rx="32"/><rect class="fw-dep" x="1584" y="5" width="411" height="837" rx="32"/>
    <g font-size="40" font-weight="700"><text class="fw-dev-t" x="35" y="74">1. Development</text><text x="482" y="74">Shared modules</text><text class="fw-dep-t" x="1614" y="74">2. Deployment</text></g>
    <rect class="fw-group" x="805" y="107" width="517" height="327" rx="18"/><text x="1063" y="168" font-size="38" font-weight="600" text-anchor="middle">Policy generation</text>
    ${Object.entries(ARROWS).map(([k, d]) => `<path class="fw-arrow" d="${d}" data-projects="${projectsWith("arrows", k)}"/>`).join("")}
    <g font-size="30" text-anchor="middle"><text x="1470" y="160">failed scene,</text><text x="1470" y="200">corrections</text><text x="1470" y="700">recovery</text><text x="575" y="545">failed: retry</text></g>
    <g text-anchor="middle">${Object.entries(PARTS).map(partSvg).join("")}</g></svg>`;

  // The figure eight: development on the left, deployment on the right, simulation where they cross.
  const point = (t) => {
    const a = Math.PI / 2 + t * 2 * Math.PI;
    return [500 + 440 * Math.cos(a), 250 + 330 * Math.sin(a) * Math.cos(a)];
  };
  const curve = (end) => {
    let d = "";
    for (let i = 0; i <= 120; i++) d += (i ? "L" : "M") + point((end * i) / 120).map((v) => v.toFixed(1)).join(" ");
    return d;
  };
  const stopSvg = ([label, , , t], i) => {
    if (i === STOPS.length - 1) return ""; // shares the crossing with "Test in simulation"
    const [x, y] = point(t);
    return `<g class="fw-stop" data-stop="${i}"><title>${label}</title><circle cx="${x}" cy="${y}" r="30"/></g>`;
  };
  const loopSvg = () => `<svg viewBox="0 0 1000 500" role="img" aria-label="A loop through development and deployment that crosses in simulation">
    <path class="fw-track" d="${curve(1)}"/><path class="fw-trail" d=""/>
    <g font-size="50" font-weight="700" text-anchor="middle"><text class="fw-dev-t" x="262" y="267">Develop</text><text class="fw-dep-t" x="738" y="267">Deploy</text></g>
    ${STOPS.map(stopSvg).join("")}<circle class="fw-dot" r="20"/></svg>`;

  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const mediaHtml = (p) => p.clip
    ? `<video muted loop playsinline ${calm ? "controls " : ""}preload="metadata" poster="assets/clips/${p.clip}.jpg" src="assets/clips/${p.clip}.mp4" aria-label="${p.name} clip"></video>`
    : `<img src="${p.image}" alt="Two-stage recipe: a base policy from simulation, then an improvement loop">`;

  function setUpFramework(root) {
    const $ = (s) => root.querySelector(s);
    $(".fw-map").innerHTML = mapSvg();
    $(".fw-loop").innerHTML = loopSvg();
    $(".fw-pick").innerHTML = Object.entries(PROJECTS)
      .map(([k, p]) => `<button class="pill" type="button" data-project="${k}">${p.name}</button>`).join("");
    const button = $(".fw-toggle");

    let shown = "";
    let stop = 0;
    let clock = 0; // time spent in the loop, in ms
    let playing = !calm;
    let held = false; // the mouse is on the map or the project buttons
    let visible = false;
    let at = STOPS[0][3]; // where the dot is on the curve
    let target = at; // where it slides to while the loop is not playing
    let rest = () => showStop(stop); // what to show again after a hover

    const playClip = () => {
      const video = $(".fw-info video");
      if (!video) return;
      if (visible) video.play().catch(() => {}); // a blocked autoplay leaves the poster
      else video.pause();
    };

    const light = (test, part) => {
      root.querySelectorAll("[data-projects]").forEach((el) => {
        const on = test(el);
        el.classList.toggle("on", on);
        el.classList.toggle("dim", !on);
        el.classList.toggle("now", Boolean(part) && el.dataset.part === part);
      });
    };

    // Fill one stop of the loop, outline the others that are covered too, and name it.
    const showOnLoop = (i, parts) => {
      const covered = parts.split(" ").map((part) => STOP_OF[part]);
      const dot = i === STOPS.length - 1 ? 3 : i;
      root.querySelectorAll(".fw-stop").forEach((el) => {
        const n = Number(el.dataset.stop);
        el.classList.toggle("on", n === dot);
        el.classList.toggle("covered", covered.includes(n));
      });
      $(".fw-caption").textContent = STOPS[i][0];
      target = STOPS[i][3];
      if (calm && !playing) move(target);
    };

    const showProject = (key, i = mainStop(key)) => {
      light((el) => has(el.dataset.projects, key), STOPS[i][2]);
      showOnLoop(i, PROJECTS[key].parts);
      root.querySelectorAll("[data-project]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.project === key)));
      if (key === shown) return;
      shown = key;
      const p = PROJECTS[key];
      $(".fw-info").innerHTML = `<div class="media">${mediaHtml(p)}</div><div><h3>${p.name}</h3><p>${p.text}</p><a href="projects/${p.page}.html">Open the project page</a></div>`;
      playClip();
    };

    const showPart = (part) => {
      const users = root.querySelector(`[data-part="${part}"]`).dataset.projects;
      light((el) => el.dataset.part === part);
      showOnLoop(STOP_OF[part], part);
      root.querySelectorAll("[data-project]").forEach((b) => b.setAttribute("aria-pressed", String(has(users, b.dataset.project))));
    };

    const move = (t) => {
      at = t;
      const [x, y] = point(t);
      $(".fw-dot").setAttribute("cx", x);
      $(".fw-dot").setAttribute("cy", y);
      $(".fw-trail").setAttribute("d", curve(t));
    };

    const showStop = (i) => {
      stop = i;
      showProject(STOPS[i][1], i);
    };

    // Stop the loop on a choice; the play button goes on from there.
    const choose = (i, show) => {
      stop = i;
      clock = i * STOP_MS;
      rest = show;
      setPlaying(false);
      show();
    };

    // On a phone the map is wider than the screen: bring the lit part into view.
    const scrollToPart = (part) => {
      const map = $(".fw-map");
      const [, , x, , w] = PARTS[part];
      const left = ((x + w / 2) / 2000) * map.scrollWidth - map.clientWidth / 2;
      map.scrollTo({ left, behavior: calm ? "auto" : "smooth" });
    };

    const setPlaying = (on) => {
      playing = on;
      button.textContent = on ? "❚❚" : "▶";
      button.setAttribute("aria-label", on ? "Pause the loop" : "Play the loop");
      if (!on) return;
      rest = () => showStop(stop);
      rest();
    };

    button.addEventListener("click", () => { held = false; setPlaying(!playing); });

    root.addEventListener("click", (event) => {
      const project = event.target.closest("[data-project]");
      const part = event.target.closest("[data-part]");
      const stopEl = event.target.closest("[data-stop]");
      if (project) {
        const key = project.dataset.project;
        choose(mainStop(key), () => showProject(key));
        scrollToPart(STOPS[stop][2]);
      } else if (part) {
        const key = part.dataset.part;
        choose(STOP_OF[key], () => showPart(key));
      } else if (stopEl) {
        const i = Number(stopEl.dataset.stop);
        choose(i, () => showStop(i));
        scrollToPart(STOPS[i][2]);
      }
    });
    // A mouse previews on hover; leaving goes back to what was shown before.
    for (const area of [$(".fw-pick"), $(".fw-map")]) {
      area.addEventListener("pointerover", (event) => {
        if (event.pointerType !== "mouse") return;
        const project = event.target.closest("[data-project]");
        const part = event.target.closest("[data-part]");
        held = true;
        if (project) showProject(project.dataset.project);
        else if (part) showPart(part.dataset.part);
        else rest();
      });
      area.addEventListener("pointerleave", () => {
        held = false;
        rest();
      });
    }

    let last = 0;
    const frame = (now) => {
      const dt = Math.min(now - last, 100);
      last = now;
      if (playing && !held && visible) {
        clock += dt;
        const turn = clock / STOP_MS;
        const i = Math.floor(turn) % STOPS.length;
        if (i !== stop) showStop(i);
        const from = STOPS[i][3];
        const to = i === STOPS.length - 1 ? 1 + STOPS[0][3] : STOPS[i + 1][3];
        const q = Math.max(0, (turn % 1 - 0.65) / 0.35); // rest at the stop, then ease to the next
        const t = from + (to - from) * q * q * (3 - 2 * q);
        move(t > 1 ? t - 1 : t);
      } else if (visible && Math.abs(target - at) > 0.0005) {
        move(calm ? target : at + (target - at) * Math.min(1, dt / 130));
      }
      requestAnimationFrame(frame);
    };

    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      playClip();
    }).observe(root);
    showStop(0);
    move(STOPS[0][3]);
    setPlaying(playing);
    requestAnimationFrame(frame); // with reduced motion the loop waits for the play button
  }

  document.querySelectorAll("[data-framework]").forEach(setUpFramework);
}
