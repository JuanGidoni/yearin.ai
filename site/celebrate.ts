// "Copied!" moment: a burst of pixel confetti in the brand colors, a pixel shockwave and sparkles from the
// button, while its label scrambles into place. Drawn on a full-screen low-res canvas (1 art px = 3 css px)
// that exists only for the 1.6 s the effect lasts.
const ACC = ["#ff6b35", "#c6f432", "#38d9ff", "#ff5cd6", "#a78bff", "#ffd23f", "#ffffff"];
const GLYPHS = "▚▞▙▟█▓▒░#$%&@*+=/\\<>";
const PX = 3;

interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  c: string;
  s: number;
  spark: boolean;
}

export function celebrate(button: HTMLElement, label: string) {
  scramble(button, label);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const cv = document.createElement("canvas");
  cv.className = "burst";
  cv.setAttribute("aria-hidden", "true");
  const W = (cv.width = Math.ceil(innerWidth / PX));
  const H = (cv.height = Math.ceil(innerHeight / PX));
  document.body.append(cv);
  const ctx = cv.getContext("2d")!;
  const r = button.getBoundingClientRect();
  const ox = (r.left + r.width / 2) / PX, oy = (r.top + r.height / 2) / PX;

  const bits: Bit[] = [];
  for (let i = 0; i < 110; i++) {
    // mostly up and out, like a fountain
    const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.5;
    const sp = 50 + Math.random() * 190;
    bits.push({
      x: ox + (Math.random() - 0.5) * (r.width / PX),
      y: oy + (Math.random() - 0.5) * (r.height / PX),
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - 40,
      life: 0,
      max: 0.8 + Math.random() * 0.8,
      c: ACC[Math.floor(Math.random() * ACC.length)],
      s: Math.random() < 0.25 ? 2 : 1,
      spark: Math.random() < 0.08,
    });
  }

  let last = performance.now(), t = 0;
  const frame = (now: number) => {
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    t += dt;
    ctx.clearRect(0, 0, W, H);

    // shockwave: a pixel ring that grows and thins out
    if (t < 0.45) {
      const k = t / 0.45;
      const rad = 6 + k * 46;
      const n = Math.round(rad * 6);
      ctx.globalAlpha = 1 - k;
      ctx.fillStyle = "#c6f432";
      for (let i = 0; i < n; i++) {
        if ((i + Math.floor(t * 30)) % 3 === 0) continue;
        const a = (i / n) * Math.PI * 2;
        ctx.fillRect(Math.round(ox + Math.cos(a) * rad * 1.6), Math.round(oy + Math.sin(a) * rad * 0.7), 1, 1);
      }
    }

    let alive = 0;
    for (const b of bits) {
      b.life += dt;
      if (b.life > b.max) continue;
      alive++;
      b.vy += 300 * dt; // gravity
      b.vx *= 0.985;
      b.vy *= 0.985;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      const k = b.life / b.max;
      // blink out at the end, like an 8-bit sprite
      if (k > 0.7 && Math.floor(b.life * 20) % 2) continue;
      ctx.globalAlpha = 1;
      ctx.fillStyle = b.c;
      const x = Math.round(b.x), y = Math.round(b.y);
      if (b.spark) {
        ctx.fillRect(x, y - 1, 1, 3);
        ctx.fillRect(x - 1, y, 3, 1);
      } else ctx.fillRect(x, y, b.s, b.s);
    }
    if (alive || t < 0.45) requestAnimationFrame(frame);
    else cv.remove();
  };
  requestAnimationFrame(frame);
}

/** Label scrambles through pixel glyphs and settles letter by letter. */
function scramble(el: HTMLElement, text: string) {
  const start = performance.now();
  const dur = 420;
  const tick = (now: number) => {
    const k = Math.min(1, (now - start) / dur);
    const settled = Math.floor(k * text.length);
    let out = text.slice(0, settled);
    for (let i = settled; i < text.length; i++) out += text[i] === " " ? " " : GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
    el.textContent = out;
    if (k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
