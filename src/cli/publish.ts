import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { home } from "./fsutil.ts";
import { publicSnapshot, recapId, UUID } from "../shared/recap.ts";
import type { Stats } from "../shared/types.ts";
import { API, apiOrigin } from "./share.ts";

export async function publishRecap(year: number, stats?: Stats, api = API, ranking?: string) {
  if (!api) throw new Error("Publishing is unavailable in this build.");
  const origin = apiOrigin(api);
  const scope = createHash("sha256").update(origin).digest("hex").slice(0, 16);
  const file = join(process.env.XDG_CONFIG_HOME || home(".config"), "yearin.ai", `recap-${year}-${scope}.json`);
  const data = stats && publicSnapshot(stats);
  if (stats && !data) {
    if (!stats.agents.length) throw new Error("No agent activity for this year.");
    if (!Number.isSafeInteger(stats.totals.tokens) || stats.totals.tokens < 0) throw new Error("Invalid token total. Retry with --no-cache.");
    throw new Error("These stats could not be validated for publication.");
  }
  let credentials: { uuid: string; key: string };
  try {
    credentials = JSON.parse(readFileSync(file, "utf8"));
    if (!UUID.test(credentials.uuid) || !/^[a-f0-9]{64}$/.test(credentials.key)) throw new Error();
  } catch (e: any) {
    if (e.code !== "ENOENT") throw new Error("Could not read the local edit key.");
    if (!stats) throw new Error(`No edit key for ${year} on ${new URL(origin).host}. Use the profile that published the recap.`);
    const key = randomBytes(32).toString("hex");
    credentials = { uuid: await recapId(key), key };
    // Persist before the request so even a lost response leaves the owner able to remove the page.
    try {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      // Never replace a key another CLI process just created.
      writeFileSync(file, JSON.stringify(credentials), { flag: "wx", mode: 0o600 });
    } catch {
      throw new Error("Could not save your edit key. Nothing was published.");
    }
  }
  const { uuid, key } = credentials;
  const response = await fetch(`${origin}/api/v1/recaps/${uuid}`, {
    method: stats ? "PUT" : "DELETE", redirect: "error", signal: AbortSignal.timeout(12000),
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json", ...(ranking && stats && { "x-yearin-ranking": ranking }) },
    body: stats ? JSON.stringify(data) : undefined,
  });
  if (response.status === 401 || response.status === 403) {
    throw new Error("The site rejected this edit key. Use the profile that published the recap.");
  }
  const result = response.ok ? await response.json() as { uuid: string; linked?: boolean } : null;
  if (result?.uuid !== uuid) throw new Error(`The site could not confirm the change (HTTP ${response.status}).`);
  if (stats && ranking && !result.linked) console.error("         Published without a ranking link. Refresh your ranking to retry.");
  if (!stats) unlinkSync(file);
  return `${origin}/r/${uuid}`;
}
