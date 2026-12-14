// Landing page: copy button right away; hero tiles after first paint; below-the-fold sections load as you approach them.
const copy = document.getElementById("copy") as HTMLButtonElement;
const cmd = document.getElementById("cmd")!;
const command = document.getElementById("cmd-text")!;
let fx: Promise<typeof import("./celebrate.ts")> | null = null;
const warmFx = () => (fx ??= import("./celebrate.ts"));
copy.addEventListener("pointerenter", warmFx, { once: true, passive: true });
copy.addEventListener("focus", warmFx, { once: true });
let reset = 0;
copy.addEventListener("click", async () => {
  let ok = true;
  try {
    await navigator.clipboard.writeText(command.textContent.trim());
  } catch {
    ok = false;
    const r = document.createRange();
    r.selectNodeContents(command);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(r);
  }
  clearTimeout(reset);
  copy.classList.remove("done");
  void copy.offsetWidth; // restart the pop animation
  copy.classList.add("done");
  cmd.classList.add("done");
  (await warmFx()).celebrate(copy, ok ? "Copied!" : "⌘C");
  reset = window.setTimeout(() => {
    copy.classList.remove("done");
    cmd.classList.remove("done");
    copy.textContent = "Copy";
  }, 1900);
});

// the command in "how it works" copies too
const npx = document.getElementById("npx");
let npxReset = 0;
npx?.addEventListener("click", async () => {
  let ok = true;
  try {
    await navigator.clipboard.writeText("npx yearin.ai");
  } catch {
    ok = false;
  }
  const code = npx.querySelector("code")!;
  npx.style.minWidth = `${npx.offsetWidth}px`; // "Copied!" is shorter: keep the line still
  (await warmFx()).celebrate(code, ok ? "Copied!" : "⌘C");
  clearTimeout(npxReset);
  npxReset = window.setTimeout(() => (code.textContent = "npx yearin.ai"), 1600);
});

const canvas = document.getElementById("demo") as HTMLCanvasElement;
const NAMES: Record<string, string> = { intro: "Intro", tokens: "Tokens", cost: "API value", days: "Days on", hours: "Peak hour", crew: "Your crew", craft: "Code", habits: "Habits", archetype: "Your achievements", summary: "Your card" };
const start = async () => {
  const [{ Player }, { loadAssets }, { demoStats }] = await Promise.all([import("../src/video/player.ts"), import("../src/video/render.ts"), import("./demo.ts")]);
  const stats = demoStats();
  await loadAssets(stats, "");
  const player = new Player(canvas, stats, { showCost: true, showProject: false, music: "pixel" });
  player.loop = true;
  player.setMuted(true);
  const watch = document.getElementById("watch")!;
  const sound = document.getElementById("sound") as HTMLButtonElement;
  const setSound = (on: boolean) => {
    sound.setAttribute("aria-pressed", String(on));
    sound.textContent = on ? "Sound on" : "Sound off";
    player.setMuted(!on);
    if (on && !player.playing) player.play();
  };
  sound.addEventListener("click", () => setSound(sound.getAttribute("aria-pressed") !== "true"));
  canvas.addEventListener("click", () => player.toggle());

  // chapters that follow the video; click one to jump there
  const list = document.getElementById("chapters")!;
  const fmt = (x: number) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, "0")}`;
  let items: HTMLElement[] = [];
  const renderChapters = () => {
    list.innerHTML = player.tl.scenes
      .map((sc, i) => `<li data-i="${i}" style="--c:${sc.accent}" role="button" tabindex="0"><b>${String(i + 1).padStart(2, "0")}</b><span>${NAMES[sc.id] || sc.id}</span><small>${fmt(sc.start)}</small><i></i></li>`)
      .join("");
    items = [...list.querySelectorAll<HTMLElement>("li")];
  };
  renderChapters();
  const jumpTo = (li: HTMLElement | null) => {
    if (!li) return;
    player.seek(player.tl.scenes[Number(li.dataset.i)].start + 0.05);
    if (!player.playing) player.play();
  };
  list.addEventListener("click", (e) => jumpTo((e.target as Element).closest<HTMLElement>("li[data-i]")));
  list.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const li = (e.target as Element).closest<HTMLElement>("li[data-i]");
    if (!li) return;
    e.preventDefault();
    jumpTo(li);
  });
  let current = -1;
  player.onTick = (t) => {
    const scenes = player.tl.scenes;
    let i = scenes.findIndex((sc) => t < sc.end);
    if (i < 0) i = scenes.length - 1;
    if (i !== current) {
      current = i;
      items.forEach((li, k) => {
        li.classList.toggle("past", k < i);
        li.classList.toggle("now", k === i);
        if (k !== i) li.style.removeProperty("--p");
      });
      watch.style.setProperty("--glow", scenes[i].accent);
    }
    const sc = scenes[i];
    items[i]?.style.setProperty("--p", Math.min(1, (t - sc.start) / (sc.end - sc.start)).toFixed(3));
  };
  player.draw();

  // soundtrack, live
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="track"]'))
    r.addEventListener("change", () => {
      player.opts.music = r.value as "pixel" | "neon" | "none";
      player.rebuild();
      if (r.value !== "none") setSound(true);
    });
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) return;
  // play only while visible
  new IntersectionObserver(([e]) => (e.isIntersecting ? player.play() : player.pause()), { threshold: 0.4 }).observe(canvas);
};
// hydrate below-the-fold sections as the user approaches them so initial load only pays for the hero
const whenNear = (el: Element | null, fn: () => void) => {
  if (!el) return;
  let ran = false;
  const go = () => {
    if (ran) return;
    ran = true;
    io.disconnect();
    fn();
  };
  const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && go(), { rootMargin: "420px 0px" });
  io.observe(el);
};
const idle = (window as any).requestIdleCallback || ((f: () => void) => setTimeout(f, 120));
idle(() => {
  import("./tiles.ts").then(({ startTiles }) => startTiles());
});
whenNear(document.getElementById("watch"), () => {
  start();
});
whenNear(document.querySelector(".band"), async () => {
  import("./reads.ts").then(({ startReads }) => startReads());
  const { agentMark, markHTML } = await import("../src/shared/logos.ts");
  for (const li of document.querySelectorAll<HTMLElement>(".agents li[data-agent]")) {
    const slot = li.querySelector(".logo");
    if (slot) slot.outerHTML = markHTML(agentMark(li.dataset.agent!, (li.querySelector(".name") || li).textContent!.trim()), 22);
  }
});
whenNear(document.querySelector(".steps"), () => {
  import("./pixels.ts").then(({ startSteps }) => startSteps());
});
whenNear(document.getElementById("levels"), () => {
  import("./levels.ts").then(({ startLevels }) => startLevels());
});
