const SITE = new URL("../", document.currentScript.src);

document.addEventListener("DOMContentLoaded", () => {
  const toggle = document.querySelector(".nav-toggle");
  const menu = document.querySelector(".site-nav ul");
  if (toggle && menu) {
    toggle.addEventListener("click", () => menu.classList.toggle("open"));
  }
  playClipsInView();
  document.querySelectorAll("[data-g1]").forEach(setUpG1);
});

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
