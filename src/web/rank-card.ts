import { best, METRICS, percentile, type Place } from "../shared/rankings.ts";
import { compact, countryName, int } from "../shared/format.ts";
import { iconPixels } from "../video/icons.ts";
import type { Stats } from "../shared/types.ts";

export function rankCard(s: Stats, accent: string) {
  const ranks = best(s.global);
  const el = document.getElementById("rank-card") as HTMLCanvasElement|null;
  if (!el || !ranks.length) return;
  const c = el.getContext("2d")!;
  function paint(p: Place) {
    c.fillStyle = "#09090e";
    c.fillRect(0,0,1200,630);
    c.fillStyle = accent+"22";
    for (let x=640; x<1200; x+=18) for (let y=0;y<630;y+=18) {
      if (Math.hypot(x-944,y-285)<260) c.fillRect(x,y,12,12);
    }
    const label = (str:string,y:number,size:number,color="#fff",width=735) => {
      c.fillStyle = color;
      c.font = `${size}px "Geist Pixel",monospace`;
      c.fillText(str,58,y,width);
    };
    const icon = iconPixels(s.archetype.id,accent);
    for (const pt of icon.px) {
      c.fillStyle = pt.color;
      c.fillRect(945+(pt.x-icon.w/2)*19,280+(pt.y-icon.h/2)*19,19,19);
    }
    label(`yearin.ai  /  ${s.year}`,82,42);
    label(percentile(p),256,145,accent);
    label(METRICS[p.metric][0],350,74);
    const local = p.local && s.global?.country ? `    #${int(p.local)} in ${countryName(s.global.country)}` : "";
    label(`#${int(p.position)} worldwide${local}`,437,36,"#ddd");
    label(`${compact(s.totals.tokens)} tokens   /   ${s.totals.activeDays} active days   /   ${s.archetype.title}`,564,39,accent,1080);
  }
  let rank = ranks[0];
  paint(rank);
  // the card spells out the country and the archetype: load the pixel font files those characters need
  const text = ranks.map((r) => METRICS[r.metric][0]).join("") + countryName(s.global?.country || "") + s.archetype.title;
  document.fonts.load('100px "Geist Pixel"', "Aa0#/" + text).then(() => paint(rank), () => {});
  const select = document.querySelector<HTMLSelectElement>("#rank-select")!;
  select.onchange = () => { rank = ranks[select.selectedIndex]; paint(rank); };
  const save = document.querySelector<HTMLButtonElement>("#rank-save")!;
  save.onclick = () => el.toBlob(blob => {
    if (!blob) return;
    const link = document.createElement("a");
    link.download = `yearin-${s.year}-${rank.metric}.png`;
    link.href = URL.createObjectURL(blob);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  });
  const share = document.querySelector<HTMLButtonElement>("#rank-share")!;
  if (!navigator.canShare) share.hidden = true;
  share.onclick = () => el.toBlob(async blob => {
    if (!blob) return;
    const files = [new File([blob],"yearin.png",{type:"image/png"})];
    if (!navigator.canShare({files})) { save.click(); return; }
    try { await navigator.share({ files, title:"My year in AI" }); } catch { /* dismissed */ }
  });
}
