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
 * Demo view: tabs that take turns every 3 seconds. Pointing at the view or focusing it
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
  const step = (by) => {
    const tab = tabs[(current() + by + tabs.length) % tabs.length];
    show(tab);
    return tab;
  };

  let timer = 0;
  let hovered = false;
  const stop = () => {
    clearInterval(timer);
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
  timer = setInterval(() => {
    if (!hovered && !document.hidden && !root.querySelector(":focus-visible")) step(1);
  }, 3000);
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
  const button = root.querySelector("button");
  button.hidden = false;
  button.addEventListener("click", async () => {
    const label = button.innerHTML;
    button.disabled = true;
    button.textContent = "Loading the simulation…";
    try {
      const { mount } = await import(new URL("js/g1/demo.js", SITE));
      await mount(root, root.dataset.g1 || "push");
    } catch (error) {
      console.error(error);
      button.disabled = false;
      button.innerHTML = label;
      root.querySelector(".g1-error").hidden = false;
    }
  });
}
