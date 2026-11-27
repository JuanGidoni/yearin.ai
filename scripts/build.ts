// Builds the npm package (dist/) and the landing page (site/dist/).
//   bun scripts/build.ts [pkg|site]
import { rmSync, mkdirSync, cpSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { join } from "node:path";

const minCSS = (css: string) =>
  css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ")
    .replace(/\s*([{}:;,>])\s*/g, "$1")
    .replace(/;}/g, "}")
    .trim();

export const root = new URL("..", import.meta.url).pathname;

async function build(opts: Parameters<typeof Bun.build>[0]) {
  const r = await Bun.build({ ...opts, throw: false } as any);
  if (!r.success) throw new Error(r.logs.map(String).join("\n"));
  return r;
}

export async function buildPkg() {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const dist = join(root, "dist");
  rmSync(dist, { recursive: true, force: true });
  await build({
    entrypoints: [join(root, "src/cli/main.ts")],
    outdir: dist,
    naming: "cli.js",
    target: "node",
    format: "esm",
    minify: true,
    define: { VIBED_VERSION: JSON.stringify(pkg.version) },
    banner: "#!/usr/bin/env node",
  });
  chmodSync(join(dist, "cli.js"), 0o755);
  const web = join(dist, "web");
  await build({
    entrypoints: [join(root, "src/web/app.ts")],
    outdir: web,
    target: "browser",
    format: "esm",
    splitting: true,
    minify: true,
    naming: { entry: "[name].[ext]", chunk: "[name]-[hash].[ext]" },
  });
  writeFileSync(join(web, "app.css"), minCSS(readFileSync(join(root, "src/web/app.css"), "utf8")));
  writeFileSync(join(web, "index.html"), readFileSync(join(root, "src/web/index.html"), "utf8").replace(/\n\s*/g, "\n"));
  cpSync(join(root, "src/web/fonts"), join(web, "fonts"), { recursive: true });
}

/**
 * Landing page into `out`. `site` is the public origin (social cards need absolute URLs); `inject` is HTML
 * appended before </body> (the dev server's live reload).
 */
export async function buildSite(o: { out?: string; site?: string; minify?: boolean; inject?: string } = {}) {
  const out = o.out || join(root, "site/dist");
  const site = (o.site || "").replace(/\/+$/, "");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  await build({
    entrypoints: [join(root, "site/main.ts")],
    outdir: out,
    target: "browser",
    format: "esm",
    splitting: true,
    minify: o.minify ?? true,
    sourcemap: o.minify === false ? "inline" : "none",
    naming: { entry: "[name].[ext]", chunk: "[name]-[hash].[ext]" },
  });
  const css = readFileSync(join(root, "site/site.css"), "utf8");
  writeFileSync(join(out, "site.css"), o.minify === false ? css : minCSS(css));
  // fresh import so the dev server picks up edits to the tiles without a restart
  const { tilesHTML } = await import(`../site/tiles.html.ts?v=${Date.now()}`);
  // REPO_URL=https://github.com/you/vibed bun run build:site
  const repo = process.env.REPO_URL || "https://github.com/midudev/vibed";
  let html = readFileSync(join(root, "site/index.html"), "utf8").replaceAll("%SITE_URL%", site).replaceAll("%REPO_URL%", repo).replace("<!--TILES-->", tilesHTML());
  if (!site) html = html.replace(/\s*<link rel="canonical"[^>]*>|\s*<meta property="og:url"[^>]*>/g, "");
  if (o.inject) html = html.replace("</body>", `${o.inject}\n  </body>`);
  writeFileSync(join(out, "index.html"), html);
  writeFileSync(join(out, "robots.txt"), `User-agent: *\nAllow: /\n${site ? `Sitemap: ${site}/sitemap.xml\n` : ""}`);
  if (site) writeFileSync(join(out, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${site}/</loc></url></urlset>\n`);
  cpSync(join(root, "src/web/fonts"), join(out, "fonts"), { recursive: true });
  cpSync(join(root, "site/public"), out, { recursive: true });
}

if (import.meta.main) {
  const only = process.argv[2];
  try {
    if (!only || only === "pkg") {
      await buildPkg();
      console.log("package → dist/");
    }
    if (!only || only === "site") {
      // SITE_URL=https://your.domain bun run build:site
      if (!process.env.SITE_URL) console.warn("  SITE_URL not set: og:image and canonical use relative URLs");
      await buildSite({ site: process.env.SITE_URL });
      console.log("site → site/dist/");
    }
  } catch (e: any) {
    console.error(e?.message || e);
    process.exit(1);
  }
}
