import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { home } from "./fsutil.ts";
import { publicStats, UUID } from "../shared/recap.ts";
import type { Stats } from "../shared/types.ts";
import { API } from "./share.ts";

export async function publishRecap(year: number, stats?: Stats, api = API) {
  if (!api) throw new Error("Publishing is unavailable in this build.");
  const { origin, protocol, hostname } = new URL(api);
  if (protocol !== "https:" && !(protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(hostname))) {
    throw new Error("Public recaps require HTTPS outside localhost.");
  }
  const scope = createHash("sha256").update(origin).digest("hex").slice(0, 16);
  const file = join(process.env.XDG_CONFIG_HOME || home(".config"), "yearin.ai", `recap-${year}-${scope}.json`);
  const data = stats && publicStats(stats);
  if (stats && !data) throw new Error("No activity to publish.");
  let credentials: { uuid: string; key: string };
  try {
    credentials = JSON.parse(readFileSync(file, "utf8"));
    if (!UUID.test(credentials.uuid) || !/^[a-f0-9]{64}$/.test(credentials.key)) throw new Error();
  } catch (e: any) {
    if (e.code !== "ENOENT") throw new Error("Could not read the local edit key.");
    if (!stats) throw new Error("No local edit key for this year and site.");
    credentials = { uuid: randomUUID(), key: randomBytes(32).toString("hex") };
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
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: stats ? JSON.stringify(data) : undefined,
  });
  if (!response.ok || (await response.json() as { uuid: string }).uuid !== uuid) throw new Error(`The site could not confirm the change (HTTP ${response.status}).`);
  if (!stats) unlinkSync(file);
  return `${origin}/r/${uuid}`;
}
