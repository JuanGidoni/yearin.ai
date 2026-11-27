// Landing page: copy button right away, the live demo video once the page is idle and visible.
const copy = document.getElementById("copy") as HTMLButtonElement;
const cmd = document.getElementById("cmd")!;
// the celebration is loaded ahead of time so the first click is instant
const fx = import("./celebrate.ts");
let reset = 0;
copy.addEventListener("click", async () => {
  let ok = true;
  try {
    await navigator.clipboard.writeText("npx vibed");
  } catch {
    ok = false;
    const r = document.createRange();
    r.selectNodeContents(document.getElementById("cmd-text")!);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(r);
  }
  clearTimeout(reset);
  copy.classList.remove("done");
  void copy.offsetWidth; // restart the pop animation
  copy.classList.add("done");
  cmd.classList.add("done");
  (await fx).celebrate(copy, ok ? "Copied!" : "⌘C");
  reset = window.setTimeout(() => {
    copy.classList.remove("done");
    cmd.classList.remove("done");
    copy.textContent = "Copy";
  }, 1900);
});

const canvas = document.getElementById("demo") as HTMLCanvasElement;
const NAMES: Record<string, string> = { intro: "Intro", tokens: "Tokens", cost: "API value", days: "Days on", hours: "Peak hour", crew: "Your crew", craft: "Code", habits: "Habits", archetype: "Your title", summary: "Your card" };
const start = async () => {
  const [{ Player }, { loadAssets }, { demoStats }] = await Promise.all([import("../src/video/player.ts"), import("../src/video/render.ts"), import("./demo.ts")]);
  const stats = demoStats();
  await loadAssets(stats, "");
  const player = new Player(canvas, stats, { handle: "@you", showCost: true, showProject: false, music: "pixel" });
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
  const fmt = (x: number) => `0:${String(Math.floor(x)).padStart(2, "0")}`;
  let items: HTMLElement[] = [];
  const renderChapters = () => {
    list.innerHTML = player.tl.scenes
      .map((sc, i) => `<li data-i="${i}" style="--c:${sc.accent}"><b>${String(i + 1).padStart(2, "0")}</b><span>${NAMES[sc.id] || sc.id}</span><small>${fmt(sc.start)}</small><i></i></li>`)
      .join("");
    items = [...list.querySelectorAll<HTMLElement>("li")];
  };
  renderChapters();
  list.addEventListener("click", (e) => {
    const li = (e.target as Element).closest<HTMLElement>("li[data-i]");
    if (!li) return;
    player.seek(player.tl.scenes[Number(li.dataset.i)].start + 0.05);
    if (!player.playing) player.play();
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
    items[i]?.style.setProperty("--p", `${Math.min(100, ((t - sc.start) / (sc.end - sc.start)) * 100).toFixed(1)}%`);
  };
  player.draw();

  // soundtrack, live
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="track"]'))
    r.addEventListener("change", () => {
      player.opts.music = r.value as "pixel" | "neon" | "none";
      player.rebuild();
      if (r.value !== "none") setSound(true);
    });
  // handle, live: jump to the card so you see it
  const handle = document.getElementById("demo-handle") as HTMLInputElement;
  let timer = 0;
  handle.addEventListener("input", () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      player.opts.handle = "@" + (handle.value.trim().replace(/^@+/, "").replace(/\s+/g, "") || "you");
      player.rebuild();
      const card = player.tl.scenes.find((sc) => sc.id === "summary");
      if (card) player.seek(card.start + 2.8);
    }, 120);
  });

  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) return;
  // play only while visible
  new IntersectionObserver(([e]) => (e.isIntersecting ? player.play() : player.pause()), { threshold: 0.4 }).observe(canvas);
};
// tile motion, level icons and the logos in the agent list come after first paint
const decorate = async () => {
  const [{ startTiles }, { agentMark, markHTML }, { ICONS }, { archetypeAccent }] = await Promise.all([
    import("./tiles.ts"),
    import("../src/shared/logos.ts"),
    import("../src/video/icons.ts"),
    import("../src/video/render.ts"),
  ]);
  // each level gets its pixel icon in its color, as crisp SVG
  for (const li of document.querySelectorAll<HTMLElement>(".lv li[data-level]")) {
    const id = li.dataset.level!;
    const rows = ICONS[id] || ICONS.vibe;
    const color = archetypeAccent(id);
    const rects = rows.flatMap((r, y) => [...r].map((ch, x) => (ch === "1" ? `<rect x="${x}" y="${y}" width="1" height="1"/>` : ""))).join("");
    li.insertAdjacentHTML("afterbegin", `<svg viewBox="0 0 ${rows[0].length} ${rows.length}" fill="${color}" aria-hidden="true">${rects}</svg>`);
    li.querySelector("b")!.style.color = color;
  }
  for (const li of document.querySelectorAll<HTMLElement>(".agents li[data-agent]")) {
    const slot = li.querySelector(".logo");
    if (slot) slot.outerHTML = markHTML(agentMark(li.dataset.agent!, li.textContent!.trim()), 22);
  }
  startTiles();
};
const idle = (window as any).requestIdleCallback || ((f: () => void) => setTimeout(f, 200));
idle(() => {
  start();
  decorate();
});
