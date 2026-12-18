const SITE = new URL("../", document.currentScript.src);

document.addEventListener("DOMContentLoaded", () => {
  const toggle = document.querySelector(".nav-toggle");
  const menu = document.querySelector(".site-nav ul");
  if (toggle && menu) {
    toggle.addEventListener("click", () => menu.classList.toggle("open"));
  }
  playClipsInView();
  document.querySelectorAll("[data-g1]").forEach(setUpG1);
  document.querySelectorAll("[data-game]").forEach(setUpGame);
  document.querySelectorAll("[data-filters]").forEach(setUpFilters);
});

/** The embedded game loads at once on a desktop; on a phone only after a tap. */
function setUpGame(root) {
  const frame = root.querySelector("iframe");
  const load = () => { if (!frame.src) frame.src = frame.dataset.src; };
  if (matchMedia("(max-width: 720px), (pointer: coarse)").matches) {
    root.classList.add("touch");
    root.querySelector(".game-play").addEventListener("click", () => {
      load();
      root.classList.add("playing");
    });
  } else {
    load();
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

/** Silent card clips load and play only while they are on screen. */
function playClipsInView() {
  const clips = document.querySelectorAll("video.clip");
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    clips.forEach((clip) => { clip.controls = true; });
    return;
  }
  const observer = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) target.play().catch(() => {}); // a blocked autoplay leaves the poster
      else target.pause();
    }
  }, { threshold: 0.25 });
  clips.forEach((clip) => observer.observe(clip));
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
      await mount(root);
    } catch (error) {
      console.error(error);
      button.disabled = false;
      button.innerHTML = label;
      root.querySelector(".g1-error").hidden = false;
    }
  });
}
