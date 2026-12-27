const SITE = new URL("../", document.currentScript.src);

document.addEventListener("DOMContentLoaded", () => {
  const toggle = document.querySelector(".nav-toggle");
  const menu = document.querySelector(".site-nav ul");
  if (toggle && menu) {
    toggle.addEventListener("click", () => menu.classList.toggle("open"));
  }
  playVideosInView();
  document.querySelectorAll("[data-g1]").forEach(setUpG1);
  document.querySelectorAll("[data-game]").forEach(setUpGame);
  document.querySelectorAll("[data-demos]").forEach(setUpDemos);
  document.querySelectorAll("[data-filters]").forEach(setUpFilters);
});

/** Botville: a short clip until the visitor asks for the game, which then replaces it. */
function setUpGame(root) {
  const frame = root.querySelector("iframe");
  root.querySelector(".play").addEventListener("click", () => {
    frame.src = frame.dataset.src;
    frame.hidden = false;
    root.classList.add("playing");
    root.querySelector(".g1-stage").remove();
  });
}

/**
 * Demo view: tabs that take turns every 3 seconds; one with several previews shows each of them first. Pointing at the view or focusing it
 * pauses the turns; choosing a tab or starting a demo ends them, so nobody loses a game.
 */
function setUpDemos(root) {
  const tabs = [...root.querySelectorAll("[role=tab]")];
  const full = root.querySelector(".full");
  const show = (tab) => {
    for (const t of tabs) {
      t.setAttribute("aria-selected", String(t === tab));
      t.tabIndex = t === tab ? 0 : -1;
      document.getElementById(t.getAttribute("aria-controls")).hidden = t !== tab;
    }
    full.href = tab.dataset.full;
  };
  const current = () => tabs.findIndex((t) => t.getAttribute("aria-selected") === "true");
  const pane = () => document.getElementById(tabs[current()].getAttribute("aria-controls"));
  const seconds = (picks) => picks.reduce((sum, pick) => sum + Number(pick.dataset.seconds), 0) || 3;
  const step = (by) => {
    const tab = tabs[(current() + by + tabs.length) % tabs.length];
    show(tab);
    const picks = [...pane().querySelectorAll("[data-pick]")];
    if (picks.length) showPreview(pane(), picks[0]);
    root.style.setProperty("--turn", `${seconds(picks)}s`);
    return tab;
  };

  let timer = 0;
  let hovered = false;
  const stop = () => {
    clearTimeout(timer);
    root.classList.remove("rotating");
  };
  tabs.forEach((tab) => tab.addEventListener("click", () => show(tab)));
  root.querySelector("[role=tablist]").addEventListener("keydown", (event) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (by) { stop(); step(by).focus(); }
  });
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  root.addEventListener("pointerenter", (event) => { hovered = event.pointerType === "mouse"; });
  root.addEventListener("pointerleave", () => { hovered = false; });
  root.addEventListener("click", stop);
  // Clicks inside the game stay in its frame; the page only sees that it loses the focus.
  window.addEventListener("blur", () => {
    if (hovered && root.contains(document.activeElement)) stop();
  });
  root.classList.add("rotating");
  const wait = () => {
    const shown = pane().querySelector("[data-pick][aria-pressed=true]");
    timer = setTimeout(() => {
      if (!hovered && !document.hidden && !root.querySelector(":focus-visible")) {
        const next = shown?.nextElementSibling;
        if (next) showPreview(pane(), next);
        else step(1);
      }
      wait();
    }, seconds(shown ? [shown] : []) * 1000);
  };
  wait();
}

/** G1 demo: play the clip of this walker from its start; the play button then starts the same walker. */
function showPreview(root, pick) {
  root.dataset.g1 = pick.dataset.pick;
  for (const b of root.querySelectorAll("[data-pick]")) b.setAttribute("aria-pressed", String(b === pick));
  for (const video of root.querySelectorAll("[data-preview]")) {
    video.hidden = video.dataset.preview !== pick.dataset.pick;
    if (!video.hidden && video.currentTime) video.currentTime = 0;
  }
}

/** Project filters: buttons with data-filter show the cards with a matching data-cat. */
function setUpFilters(bar) {
  const items = document.querySelectorAll("[data-cat]");
  bar.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-filter]");
    if (!button) return;
    bar.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
    items.forEach((item) => {
      item.hidden = button.dataset.filter !== "all" && !item.dataset.cat.split(" ").includes(button.dataset.filter);
    });
  });
}

/**
 * Every video plays, muted, while it is on screen. Browsers only start muted videos by
 * themselves; those with controls can be unmuted. One that a visitor pauses stays paused.
 * The framework section (framework.js) runs its own clip.
 */
function playVideosInView() {
  const videos = [...document.querySelectorAll("video")].filter((v) => !v.closest("[data-framework]"));
  const inView = new Set();
  const pausedByVisitor = new Set();
  const observer = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) {
        inView.add(target);
        if (!pausedByVisitor.has(target) && !target.ended) target.play().catch(() => {}); // a blocked autoplay leaves the poster
      } else {
        inView.delete(target);
        target.pause();
      }
    }
  }, { threshold: 0.25 });
  // People who asked for less motion need a way to stop the clips.
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  for (const video of videos) {
    video.muted = true;
    video.playsInline = true;
    if (calm) video.controls = true;
    video.addEventListener("pause", () => {
      const shown = inView.has(video) && video.clientWidth && !document.hidden; // not a closed tab
      if (shown && !video.ended) pausedByVisitor.add(video);
    });
    video.addEventListener("play", () => pausedByVisitor.delete(video));
    observer.observe(video);
  }
}

/** The G1 demo: a short clip until the visitor asks for the live simulation. */
function setUpG1(root) {
  const button = root.querySelector(".play");
  const picks = root.querySelectorAll("[data-pick]");
  for (const pick of picks) pick.addEventListener("click", () => showPreview(root, pick));
  button.hidden = false;
  button.addEventListener("click", async () => {
    const label = button.innerHTML;
    for (const b of [button, ...picks]) b.disabled = true;
    button.textContent = "Loading the simulation…";
    try {
      const { mount } = await import(new URL("js/g1/demo.js", SITE));
      await mount(root, root.dataset.g1 || "push");
    } catch (error) {
      console.error(error);
      for (const b of [button, ...picks]) b.disabled = false;
      button.innerHTML = label;
      root.querySelector(".g1-error").hidden = false;
    }
  });
}
